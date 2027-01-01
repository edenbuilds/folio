import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { MoreHorizontalIcon } from "../components/Icons";
import { formatBytes, formatError, uint8ToBase64 } from "../lib/format";
import { saveImageBytes } from "../lib/ipc";
import type { ImageViewerHandle } from "../types/document";

type ImageTool = "none" | "crop" | "pen" | "rect" | "arrow" | "text";

interface RectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const PEN_COLORS = [
  { label: "Cobalt", value: "#3760F9" },
  { label: "Ink", value: "#17161B" },
  { label: "Muted", value: "#52515E" },
  { label: "Red", value: "#DC2626" },
] as const;

interface Props {
  docId: string;
  streamUrl: string;
  mimeType: string;
  width: number | null;
  height: number | null;
  formatLabel: string;
  sizeBytes: number;
  editMode: boolean;
  isActive?: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onMetaChange?: (meta: {
    width: number;
    height: number;
    zoomPercent: number;
    zoomMode: "fit" | "actual" | "custom";
  }) => void;
}

export const ImageViewer = forwardRef<ImageViewerHandle, Props>(function ImageViewer(
  {
    docId,
    streamUrl,
    mimeType,
    width,
    height,
    formatLabel,
    sizeBytes,
    editMode,
    isActive = true,
    onDirtyChange,
    onMetaChange,
  },
  ref
) {
  const [zoomMode, setZoomMode] = useState<"fit" | "actual" | "custom">("fit");
  const [zoom, setZoom] = useState(1);
  const [checkerboard, setCheckerboard] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({
    w: width ?? 0,
    h: height ?? 0,
  });
  const [tool, setTool] = useState<ImageTool>("none");
  const [color, setColor] = useState<string>("#3760F9");
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [textDraft, setTextDraft] = useState("Label");
  const [cropRect, setCropRect] = useState<RectBox | null>(null);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [isPanning, setIsPanning] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const pendingCenterRef = useRef<{ x: number; y: number } | null>(null);
  const panRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const drawingRef = useRef<{
    startX: number;
    startY: number;
    baseDataUrl: string | null;
  } | null>(null);
  const loadedUrlRef = useRef<string | null>(null);

  const captureZoomCenter = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    pendingCenterRef.current = {
      x: el.scrollWidth > 0 ? (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth : 0.5,
      y: el.scrollHeight > 0 ? (el.scrollTop + el.clientHeight / 2) / el.scrollHeight : 0.5,
    };
  }, []);

  useEffect(() => {
    const center = pendingCenterRef.current;
    if (!center || zoomMode === "fit") return;
    pendingCenterRef.current = null;
    const raf = requestAnimationFrame(() => {
      const el = stageRef.current;
      if (!el) return;
      el.scrollLeft = Math.max(0, center.x * el.scrollWidth - el.clientWidth / 2);
      el.scrollTop = Math.max(0, center.y * el.scrollHeight - el.clientHeight / 2);
    });
    return () => cancelAnimationFrame(raf);
  }, [zoom, zoomMode]);

  useEffect(() => {
    if (!isPanning) return;
    const onMove = (e: MouseEvent) => {
      const pan = panRef.current;
      const el = stageRef.current;
      if (!pan || !el) return;
      el.scrollLeft = pan.scrollLeft - (e.clientX - pan.startX);
      el.scrollTop = pan.scrollTop - (e.clientY - pan.startY);
    };
    const onUp = () => {
      panRef.current = null;
      setIsPanning(false);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [isPanning]);

  useEffect(() => {
    if (!isActive || editMode || zoomMode === "fit") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = stageRef.current;
      if (!el) return;
      if (e.key === "ArrowUp") {
        e.preventDefault();
        el.scrollBy({ top: -80, behavior: "smooth" });
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        el.scrollBy({ top: 80, behavior: "smooth" });
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        el.scrollBy({ left: -80, behavior: "smooth" });
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        el.scrollBy({ left: 80, behavior: "smooth" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isActive, editMode, zoomMode]);

  const handleStageMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (editMode || zoomMode === "fit" || e.button !== 0) return;
    const el = stageRef.current;
    if (!el) return;
    e.preventDefault();
    panRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    };
    setIsPanning(true);
  };

  const loadImageToCanvas = useCallback(async () => {
    setError(null);
    try {
      const resp = await fetch(streamUrl);
      if (!resp.ok) throw new Error(`Image load failed (${resp.status}).`);
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Failed to decode image."));
        img.src = objUrl;
      });
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(img, 0, 0);
        setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
        loadedUrlRef.current = canvas.toDataURL("image/png");
      }
      URL.revokeObjectURL(objUrl);
      setUndoStack([]);
      setRedoStack([]);
      setCropRect(null);
      onDirtyChange(false);
    } catch (err) {
      setError(formatError(err));
    }
  }, [streamUrl, onDirtyChange]);

  useEffect(() => {
    onMetaChange?.({
      width: naturalSize.w,
      height: naturalSize.h,
      zoomPercent: Math.round(zoom * 100),
      zoomMode,
    });
  }, [naturalSize.w, naturalSize.h, zoom, zoomMode, onMetaChange]);

  useEffect(() => {
    if (!editMode) {
      setTool("none");
      setCropRect(null);
      return;
    }
    if (!canvasRef.current) return;
    void loadImageToCanvas();
  }, [editMode, loadImageToCanvas]);

  const pushSnapshot = useCallback(
    (snapshotDataUrl: string) => {
      setUndoStack((prev) => [...prev.slice(-19), snapshotDataUrl]);
      setRedoStack([]);
      onDirtyChange(true);
    },
    [onDirtyChange]
  );

  const restoreSnapshot = useCallback((dataUrl: string) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const img = new Image();
    img.onload = () => {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      ctx?.drawImage(img, 0, 0);
      setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.src = dataUrl;
  }, []);

  const handleUndo = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || undoStack.length === 0) return;
    const currentData = canvas.toDataURL("image/png");
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r.slice(-19), currentData]);
    restoreSnapshot(prev);
    onDirtyChange(undoStack.length > 1);
  }, [undoStack, restoreSnapshot, onDirtyChange]);

  const handleRedo = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || redoStack.length === 0) return;
    const currentData = canvas.toDataURL("image/png");
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((u) => [...u.slice(-19), currentData]);
    restoreSnapshot(next);
    onDirtyChange(true);
  }, [redoStack, restoreSnapshot, onDirtyChange]);

  const rotate90 = (direction: -1 | 1) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    pushSnapshot(canvas.toDataURL("image/png"));
    const off = document.createElement("canvas");
    off.width = canvas.width;
    off.height = canvas.height;
    off.getContext("2d")?.drawImage(canvas, 0, 0);

    canvas.width = off.height;
    canvas.height = off.width;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((direction * Math.PI) / 2);
    ctx.drawImage(off, -off.width / 2, -off.height / 2);
    ctx.restore();
    setNaturalSize({ w: canvas.width, h: canvas.height });
    setCropRect(null);
  };

  const flip = (axis: "h" | "v") => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    pushSnapshot(canvas.toDataURL("image/png"));
    const off = document.createElement("canvas");
    off.width = canvas.width;
    off.height = canvas.height;
    off.getContext("2d")?.drawImage(canvas, 0, 0);

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    if (axis === "h") {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    } else {
      ctx.translate(0, canvas.height);
      ctx.scale(1, -1);
    }
    ctx.drawImage(off, 0, 0);
    ctx.restore();
  };

  const applyCrop = () => {
    const canvas = canvasRef.current;
    if (!canvas || !cropRect || cropRect.w < 4 || cropRect.h < 4) return;
    pushSnapshot(canvas.toDataURL("image/png"));
    const off = document.createElement("canvas");
    const w = Math.max(1, Math.round(cropRect.w));
    const h = Math.max(1, Math.round(cropRect.h));
    off.width = w;
    off.height = h;
    off
      .getContext("2d")
      ?.drawImage(
        canvas,
        Math.round(cropRect.x),
        Math.round(cropRect.y),
        w,
        h,
        0,
        0,
        w,
        h
      );
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")?.drawImage(off, 0, 0);
    setNaturalSize({ w, h });
    setCropRect(null);
    setTool("none");
  };

  const getCanvasPoint = (e: ReactMouseEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const drawArrow = (
    ctx: CanvasRenderingContext2D,
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ) => {
    const headLen = Math.max(12, strokeWidth * 3.5);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = strokeWidth;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - headLen * Math.cos(angle - Math.PI / 6),
      y2 - headLen * Math.sin(angle - Math.PI / 6)
    );
    ctx.lineTo(
      x2 - headLen * Math.cos(angle + Math.PI / 6),
      y2 - headLen * Math.sin(angle + Math.PI / 6)
    );
    ctx.closePath();
    ctx.fill();
  };

  const onMouseDown = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!editMode || tool === "none" || !canvas) return;
    const pt = getCanvasPoint(e);

    if (tool === "text") {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      pushSnapshot(canvas.toDataURL("image/png"));
      ctx.fillStyle = color;
      ctx.font = `600 ${Math.max(18, Math.round(canvas.width * 0.032))}px -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`;
      ctx.fillText(textDraft.trim() || "Label", pt.x, pt.y);
      return;
    }

    const baseDataUrl =
      tool === "rect" || tool === "arrow" ? canvas.toDataURL("image/png") : null;
    if (tool === "pen") {
      pushSnapshot(canvas.toDataURL("image/png"));
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.strokeStyle = color;
        ctx.lineWidth = strokeWidth;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
      }
    }
    if (tool === "crop") {
      setCropRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
    }
    drawingRef.current = { startX: pt.x, startY: pt.y, baseDataUrl };
  };

  const onMouseMove = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    const state = drawingRef.current;
    const canvas = canvasRef.current;
    if (!state || !canvas) return;
    const pt = getCanvasPoint(e);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (tool === "pen") {
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      return;
    }

    if (tool === "crop") {
      setCropRect({
        x: Math.min(state.startX, pt.x),
        y: Math.min(state.startY, pt.y),
        w: Math.abs(pt.x - state.startX),
        h: Math.abs(pt.y - state.startY),
      });
      return;
    }

    if ((tool === "rect" || tool === "arrow") && state.baseDataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        if (tool === "rect") {
          ctx.strokeStyle = color;
          ctx.lineWidth = strokeWidth;
          ctx.strokeRect(
            Math.min(state.startX, pt.x),
            Math.min(state.startY, pt.y),
            Math.abs(pt.x - state.startX),
            Math.abs(pt.y - state.startY)
          );
        } else {
          drawArrow(ctx, state.startX, state.startY, pt.x, pt.y);
        }
      };
      img.src = state.baseDataUrl;
    }
  };

  const onMouseUp = () => {
    const state = drawingRef.current;
    drawingRef.current = null;
    if (!state) return;
    if ((tool === "rect" || tool === "arrow") && state.baseDataUrl) {
      pushSnapshot(state.baseDataUrl);
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      save: async (saveAsPath?: string) => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        setSaving(true);
        setError(null);
        try {
          let targetMime = "image/png";
          const lowerPath = (saveAsPath ?? "").toLowerCase();
          if (lowerPath.endsWith(".jpg") || lowerPath.endsWith(".jpeg")) {
            targetMime = "image/jpeg";
          } else if (lowerPath.endsWith(".webp")) {
            targetMime = "image/webp";
          } else if (mimeType === "image/jpeg" || mimeType === "image/webp") {
            targetMime = mimeType;
          }
          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, targetMime, 0.92)
          );
          if (!blob) throw new Error("Failed to export edited image.");
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const res = await saveImageBytes({
            docId,
            bytesBase64: uint8ToBase64(bytes),
            saveAsPath,
          });
          setUndoStack([]);
          setRedoStack([]);
          onDirtyChange(false);
          return res;
        } catch (err) {
          setError(formatError(err));
          return null;
        } finally {
          setSaving(false);
        }
      },
      zoomIn: () => {
        captureZoomCenter();
        setZoomMode("custom");
        setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)));
      },
      zoomOut: () => {
        captureZoomCenter();
        setZoomMode("custom");
        setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)));
      },
      resetZoom: () => {
        captureZoomCenter();
        setZoomMode("actual");
        setZoom(1);
      },
      toggleFitActual: () => {
        setZoomMode((mode) => {
          if (mode === "fit") {
            captureZoomCenter();
            setZoom(1);
            return "actual";
          }
          return "fit";
        });
      },
    }),
    [docId, mimeType, onDirtyChange, captureZoomCenter]
  );

  const displayStyle: React.CSSProperties =
    zoomMode === "fit"
      ? { maxWidth: "100%", maxHeight: "100%", width: "auto", height: "auto" }
      : zoomMode === "actual"
        ? { width: naturalSize.w || undefined, height: "auto", maxWidth: "none" }
        : {
            width: naturalSize.w ? Math.round(naturalSize.w * zoom) : `${Math.round(zoom * 100)}%`,
            height: "auto",
            maxWidth: "none",
          };

  return (
    <div className="image-shell">
      <div className="editor-toolbar">
        <div className="toolbar-compact-group" role="group" aria-label="Image zoom controls">
          <button
            className="mac-btn pill-tool"
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            onClick={() => {
              captureZoomCenter();
              setZoomMode("custom");
              setZoom((z) => Math.max(0.25, +(z - 0.25).toFixed(2)));
            }}
          >
            -
          </button>
          <button
            className="mac-btn pill-tool"
            type="button"
            aria-label="Toggle fit or 100%"
            title={zoomMode === "fit" ? "View at 100%" : "Fit to window"}
            onClick={() => {
              captureZoomCenter();
              if (zoomMode === "fit") {
                setZoomMode("actual");
                setZoom(1);
              } else {
                setZoomMode("fit");
              }
            }}
          >
            {zoomMode === "fit" ? "Fit" : `${Math.round(zoom * 100)}%`}
          </button>
          <button
            className="mac-btn pill-tool"
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            onClick={() => {
              captureZoomCenter();
              setZoomMode("custom");
              setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)));
            }}
          >
            +
          </button>
        </div>
        <span className="toolbar-spacer" />
        {saving && <span className="status-pill">Saving...</span>}
        <span className="meta-pill">
          {naturalSize.w && naturalSize.h ? `${naturalSize.w}×${naturalSize.h} px` : "Image"} ·{" "}
          {formatLabel} · {formatBytes(sizeBytes)}
        </span>
        <div className="viewer-more-wrap">
          <button
            type="button"
            className={`mac-btn pill-tool ${moreOpen ? "active" : ""}`}
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            aria-label="More image actions"
            title="More image actions"
            onClick={() => setMoreOpen((v) => !v)}
          >
            <MoreHorizontalIcon />
          </button>
          {moreOpen && (
            <div className="viewer-more-menu" role="menu" aria-label="Image actions">
              <button
                type="button"
                role="menuitem"
                className={`popover-item ${checkerboard ? "is-active" : ""}`}
                onClick={() => { setCheckerboard((v) => !v); setMoreOpen(false); }}
              >
                <span>{checkerboard ? "Hide Transparency Grid" : "Show Transparency Grid"}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="popover-item"
                onClick={() => { setZoomMode("fit"); setMoreOpen(false); }}
              >
                <span>Fit to Window</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="popover-item"
                onClick={() => {
                  captureZoomCenter();
                  setZoomMode("actual");
                  setZoom(1);
                  setMoreOpen(false);
                }}
              >
                <span>Actual Size (100%)</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {editMode && (
        <div className="editor-subtoolbar">
          <button className="mac-btn pill-tool" type="button" onClick={() => rotate90(-1)}>
            Rotate L
          </button>
          <button className="mac-btn pill-tool" type="button" onClick={() => rotate90(1)}>
            Rotate R
          </button>
          <button className="mac-btn pill-tool" type="button" onClick={() => flip("h")}>
            Flip H
          </button>
          <button className="mac-btn pill-tool" type="button" onClick={() => flip("v")}>
            Flip V
          </button>
          <span className="toolbar-divider" />
          <button
            className={`mac-btn pill-tool ${tool === "crop" ? "active" : ""}`}
            type="button"
            onClick={() => {
              setTool("crop");
              setCropRect(null);
            }}
          >
            Crop
          </button>
          {cropRect && cropRect.w >= 4 && cropRect.h >= 4 && (
            <button className="mac-btn pill-tool primary" type="button" onClick={applyCrop}>
              Apply Crop
            </button>
          )}
          <span className="toolbar-divider" />
          {(["pen", "rect", "arrow", "text"] as const).map((t) => (
            <button
              key={t}
              className={`mac-btn pill-tool ${tool === t ? "active" : ""}`}
              type="button"
              onClick={() => setTool(t)}
            >
              {t === "pen" ? "Pen" : t === "rect" ? "Rect" : t === "arrow" ? "Arrow" : "Text"}
            </button>
          ))}
          {tool === "text" && (
            <input
              className="mac-search compact"
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              placeholder="Text..."
            />
          )}
          <div className="swatch-row">
            {PEN_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                className={`color-dot ${color === c.value ? "active" : ""}`}
                style={{ background: c.value }}
                onClick={() => setColor(c.value)}
                title={c.label}
              />
            ))}
          </div>
          <input
            type="range"
            min={2}
            max={16}
            value={strokeWidth}
            onChange={(e) => setStrokeWidth(Number(e.target.value))}
            title="Stroke width"
          />
          <span className="toolbar-spacer" />
          <button
            className="mac-btn pill-tool"
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
          >
            Undo
          </button>
          <button
            className="mac-btn pill-tool"
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
          >
            Redo
          </button>
        </div>
      )}

      {error && <div className="viewer-inline-error">{error}</div>}

      <div
        ref={stageRef}
        className={`image-stage ${checkerboard ? "is-checkerboard" : ""} ${!editMode && zoomMode !== "fit" ? "is-pannable" : ""} ${isPanning ? "is-panning" : ""}`}
        onMouseDown={handleStageMouseDown}
      >
        {editMode ? (
          <div className="image-canvas-wrap">
            <canvas
              ref={canvasRef}
              className={`image-editor-canvas ${tool !== "none" ? "is-drawing" : ""}`}
              style={displayStyle}
              onMouseDown={onMouseDown}
              onMouseMove={onMouseMove}
              onMouseUp={onMouseUp}
            />
            {cropRect && naturalSize.w > 0 && naturalSize.h > 0 && (
              <div
                className="image-crop-box"
                style={{
                  left: `${(cropRect.x / naturalSize.w) * 100}%`,
                  top: `${(cropRect.y / naturalSize.h) * 100}%`,
                  width: `${(cropRect.w / naturalSize.w) * 100}%`,
                  height: `${(cropRect.h / naturalSize.h) * 100}%`,
                }}
              />
            )}
          </div>
        ) : (
          <img
            src={streamUrl}
            alt="Document preview"
            className="image-preview-img"
            draggable={false}
            style={displayStyle}
            onLoad={(e) =>
              setNaturalSize({
                w: e.currentTarget.naturalWidth,
                h: e.currentTarget.naturalHeight,
              })
            }
          />
        )}
      </div>
    </div>
  );
});
