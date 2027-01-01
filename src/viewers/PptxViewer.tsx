import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MoreHorizontalIcon,
} from "../components/Icons";
import { formatError } from "../lib/format";
import { savePptx } from "../lib/ipc";
import type {
  PptxSlide,
  PptxSlideEdit,
  PptxViewerHandle,
  SearchMatchState,
} from "../types/document";

interface SlideModel {
  key: string;
  sourceIndex: number | null;
  title: string;
  bodyParagraphs: string[];
  notes: string;
  backgroundColor: string | null;
  original: PptxSlide | null;
  modified: boolean;
}

function slideToModel(slide: PptxSlide): SlideModel {
  const bodyParagraphs: string[] = [];
  for (const box of slide.textBoxes) {
    if (box.isTitle) continue;
    for (const p of box.paragraphs) {
      const text = p.runs.map((r) => r.text).join("").trim();
      if (text) bodyParagraphs.push(text);
    }
  }
  return {
    key: `orig-${slide.index}-${slide.sourcePath}`,
    sourceIndex: slide.index,
    title: slide.title,
    bodyParagraphs,
    notes: slide.notes,
    backgroundColor: slide.backgroundColor,
    original: slide,
    modified: false,
  };
}

function cloneModels(models: SlideModel[]): SlideModel[] {
  return models.map((m) => ({
    ...m,
    bodyParagraphs: [...m.bodyParagraphs],
  }));
}

function normalizeColor(raw: string | null): string {
  if (!raw) return "#FFFFFF";
  const trimmed = raw.trim();
  if (trimmed.startsWith("#")) return trimmed;
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed}`;
  return trimmed;
}

function highlightText(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q || !text) return text;
  const lower = text.toLowerCase();
  const qLower = q.toLowerCase();
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let idx = lower.indexOf(qLower, cursor);
  if (idx === -1) return text;
  while (idx !== -1) {
    if (idx > cursor) parts.push(text.slice(cursor, idx));
    parts.push(
      <mark key={`${idx}-${cursor}`} className="folio-find">
        {text.slice(idx, idx + q.length)}
      </mark>
    );
    cursor = idx + q.length;
    idx = lower.indexOf(qLower, cursor);
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

function slideText(model: SlideModel): string {
  const chunks: string[] = [model.title, ...model.bodyParagraphs, model.notes];
  if (model.original) {
    for (const tbl of model.original.tables) {
      for (const row of tbl.rows) {
        chunks.push(row.join(" "));
      }
    }
  }
  return chunks.join("\n");
}

function renderSlideContent(model: SlideModel, isThumb: boolean, query: string) {
  const orig = model.original;
  const showRichOriginal = orig && !model.modified;

  if (showRichOriginal) {
    return (
      <>
        {orig.images.map((img, i) => (
          <img
            key={`img-${i}`}
            src={img.dataUri}
            alt={img.alt ?? ""}
            className="pptx-elem-img"
            style={{
              left: `${img.xPct ?? 10}%`,
              top: `${img.yPct ?? 18}%`,
              width: `${img.wPct ?? 40}%`,
              height: img.hPct ? `${img.hPct}%` : "auto",
            }}
          />
        ))}
        {orig.textBoxes.map((box, i) => (
          <div
            key={box.id || `tb-${i}`}
            className={`pptx-textbox ${box.isTitle ? "is-title" : ""}`}
            style={{
              left: `${box.xPct ?? 6}%`,
              top: `${box.yPct ?? (box.isTitle ? 7 : 22)}%`,
              width: `${box.wPct ?? 88}%`,
              height: box.hPct ? `${box.hPct}%` : "auto",
            }}
          >
            {box.paragraphs.map((p, pIdx) => {
              const align = (p.align as React.CSSProperties["textAlign"]) || "left";
              const bullet = p.bulletLevel !== null && p.bulletLevel >= 0 && !box.isTitle;
              return (
                <div
                  key={pIdx}
                  className={`pptx-para ${bullet ? "has-bullet" : ""}`}
                  style={{
                    textAlign: align,
                    paddingLeft: bullet ? `${(p.bulletLevel ?? 0) * 10 + 14}px` : undefined,
                  }}
                >
                  {p.runs.map((run, rIdx) => {
                    const baseSize = run.fontSizePt ?? (box.isTitle ? 32 : 18);
                    const scaledPx = isThumb
                      ? Math.max(4, baseSize * 0.22)
                      : Math.max(10, baseSize * 0.95);
                    return (
                      <span
                        key={rIdx}
                        style={{
                          fontWeight: run.bold || box.isTitle ? 700 : 400,
                          fontStyle: run.italic ? "italic" : "normal",
                          fontSize: `${scaledPx}px`,
                          color: run.color ? normalizeColor(run.color) : "#17161B",
                        }}
                      >
                        {isThumb ? run.text : highlightText(run.text, query)}
                      </span>
                    );
                  })}
                </div>
              );
            })}
          </div>
        ))}
        {orig.tables.map((tbl, tIdx) => (
          <div
            key={`tbl-${tIdx}`}
            className="pptx-table-wrap"
            style={{
              left: `${tbl.xPct ?? 6}%`,
              top: `${tbl.yPct ?? 26}%`,
              width: `${tbl.wPct ?? 88}%`,
              height: tbl.hPct ? `${tbl.hPct}%` : "auto",
            }}
          >
            <table className={`pptx-table ${isThumb ? "is-thumb" : ""}`}>
              <tbody>
                {tbl.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) =>
                      rIdx === 0 ? (
                        <th key={cIdx}>{isThumb ? cell : highlightText(cell, query)}</th>
                      ) : (
                        <td key={cIdx}>{isThumb ? cell : highlightText(cell, query)}</td>
                      )
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </>
    );
  }

  // Edited or newly added slide preview.
  return (
    <div className={`pptx-simple-layout ${isThumb ? "is-thumb" : ""}`}>
      <h2 className="pptx-simple-title">
        {isThumb ? model.title || "Untitled Slide" : highlightText(model.title || "Untitled Slide", query)}
      </h2>
      <ul className="pptx-simple-body">
        {model.bodyParagraphs
          .filter((p) => p.trim().length > 0)
          .map((p, i) => (
            <li key={i}>{isThumb ? p : highlightText(p, query)}</li>
          ))}
      </ul>
    </div>
  );
}

const BG_SWATCHES = ["#FFFFFF", "#F1F2F6", "#DAD9FB", "#17161B", "#3760F9"];

interface Props {
  docId: string;
  initialSlides: PptxSlide[];
  aspectRatio: number;
  editMode: boolean;
  isActive?: boolean;
  searchQuery?: string;
  onDirtyChange: (dirty: boolean) => void;
  onMatchStateChange?: (state: SearchMatchState) => void;
  onMetaChange?: (meta: { slideIndex: number; slideCount: number; titles: string[]; zoom: number }) => void;
}

export const PptxViewer = forwardRef<PptxViewerHandle, Props>(function PptxViewer(
  {
    docId,
    initialSlides,
    aspectRatio,
    editMode,
    isActive = true,
    searchQuery = "",
    onDirtyChange,
    onMatchStateChange,
    onMetaChange,
  },
  ref
) {
  const [slides, setSlides] = useState<SlideModel[]>(() => initialSlides.map(slideToModel));
  const [activeIdx, setActiveIdx] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [presenting, setPresenting] = useState(false);
  const [fit, setFit] = useState(1);
  const [notesOpen, setNotesOpen] = useState(false);
  const [thumbsOpen, setThumbsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [activeHitIdx, setActiveHitIdx] = useState(0);
  const [undoStack, setUndoStack] = useState<SlideModel[][]>([]);
  const [redoStack, setRedoStack] = useState<SlideModel[][]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [slideDrag, setSlideDrag] = useState<{
    fromIdx: number;
    overIdx: number;
    side: "above" | "below";
  } | null>(null);

  const safeRatio = aspectRatio > 0.3 && aspectRatio < 4 ? aspectRatio : 16 / 9;

  useEffect(() => {
    setSlides(initialSlides.map(slideToModel));
    setActiveIdx(0);
    setUndoStack([]);
    setRedoStack([]);
    onDirtyChange(false);
  }, [docId, initialSlides, onDirtyChange]);

  useEffect(() => {
    onMetaChange?.({
      slideIndex: activeIdx,
      slideCount: slides.length,
      titles: slides.map((s, i) => s.title.trim() || `Slide ${i + 1}`),
      zoom,
    });
  }, [activeIdx, slides, zoom, onMetaChange]);

  const current = slides[activeIdx] ?? slides[0];

  useEffect(() => {
    if (!isActive) setPresenting(false);
  }, [isActive]);

  useEffect(() => {
    const modal = dialog.current;
    const area = stage.current;
    if (!presenting || !modal || !area) return;
    modal.showModal();
    const resize = () => setFit(Math.min(area.clientWidth, area.clientHeight * safeRatio) / 960);
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(area);
    return () => {
      observer.disconnect();
      modal.close();
    };
  }, [presenting, safeRatio]);

  const advance = (step: number) =>
    setActiveIdx(i => Math.max(0, Math.min(slides.length - 1, i + step)));

  const commitChange = useCallback(
    (updater: (next: SlideModel[]) => void) => {
      setSlides((prev) => {
        setUndoStack((u) => [...u.slice(-49), cloneModels(prev)]);
        setRedoStack([]);
        const next = cloneModels(prev);
        updater(next);
        onDirtyChange(true);
        return next;
      });
    },
    [onDirtyChange]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r.slice(-49), cloneModels(slides)]);
      setSlides(last);
      onDirtyChange(prev.length > 1);
      setActiveIdx((idx) => Math.min(idx, Math.max(0, last.length - 1)));
      return prev.slice(0, -1);
    });
  }, [slides, onDirtyChange]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setUndoStack((u) => [...u.slice(-49), cloneModels(slides)]);
      setSlides(last);
      onDirtyChange(true);
      setActiveIdx((idx) => Math.min(idx, Math.max(0, last.length - 1)));
      return prev.slice(0, -1);
    });
  }, [slides, onDirtyChange]);

  const matchingSlideIndices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [] as number[];
    const matches: number[] = [];
    slides.forEach((s, idx) => {
      if (slideText(s).toLowerCase().includes(q)) matches.push(idx);
    });
    return matches;
  }, [slides, searchQuery]);

  useEffect(() => {
    if (!searchQuery.trim()) {
      setActiveHitIdx(0);
      onMatchStateChange?.({ currentMatch: 0, totalMatches: 0 });
      return;
    }
    if (matchingSlideIndices.length === 0) {
      setActiveHitIdx(0);
      onMatchStateChange?.({ currentMatch: 0, totalMatches: 0 });
      return;
    }
    setActiveHitIdx(0);
    setActiveIdx(matchingSlideIndices[0]);
    onMatchStateChange?.({ currentMatch: 1, totalMatches: matchingSlideIndices.length });
  }, [searchQuery, matchingSlideIndices, onMatchStateChange]);

  const jumpHit = useCallback(
    (delta: number) => {
      if (matchingSlideIndices.length === 0) return;
      const next =
        (activeHitIdx + delta + matchingSlideIndices.length) % matchingSlideIndices.length;
      setActiveHitIdx(next);
      setActiveIdx(matchingSlideIndices[next]);
      onMatchStateChange?.({
        currentMatch: next + 1,
        totalMatches: matchingSlideIndices.length,
      });
    },
    [matchingSlideIndices, activeHitIdx, onMatchStateChange]
  );

  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        return;
      }
      if (e.defaultPrevented || document.querySelector(
        'dialog[open], [role="dialog"]:not([inert] *), .side-drawer.is-open'
      )) return;
      if (e.key === "F5" || (e.metaKey && e.shiftKey && e.key === "Enter")) {
        e.preventDefault();
        setPresenting(true);
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (editMode && mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (!editMode && !mod && !e.altKey) {
        if (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "PageUp") {
          e.preventDefault();
          if (activeIdx > 0) setActiveIdx((i) => i - 1);
        } else if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "PageDown") {
          e.preventDefault();
          if (activeIdx < slides.length - 1) setActiveIdx((i) => i + 1);
        } else if (e.key === "Home") {
          e.preventDefault();
          setActiveIdx(0);
        } else if (e.key === "End") {
          e.preventDefault();
          if (slides.length > 0) setActiveIdx(slides.length - 1);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isActive, editMode, activeIdx, slides.length, handleUndo, handleRedo]);

  const updateCurrentSlide = (patch: Partial<SlideModel>) => {
    commitChange((next) => {
      const target = next[activeIdx];
      if (!target) return;
      Object.assign(target, patch);
      target.modified = true;
    });
  };

  const addSlide = () => {
    const newSlide: SlideModel = {
      key: `new-${Date.now()}`,
      sourceIndex: null,
      title: `Slide ${slides.length + 1}`,
      bodyParagraphs: ["Add bullet point"],
      notes: "",
      backgroundColor: "#FFFFFF",
      original: null,
      modified: true,
    };
    commitChange((next) => {
      next.splice(activeIdx + 1, 0, newSlide);
    });
    setActiveIdx((i) => i + 1);
  };

  const deleteSlide = () => {
    if (slides.length <= 1) {
      setError("Presentation must contain at least one slide.");
      return;
    }
    const targetIdx = activeIdx;
    commitChange((next) => {
      next.splice(targetIdx, 1);
    });
    setActiveIdx((i) => Math.max(0, Math.min(i, slides.length - 2)));
  };

  const reorderSlide = useCallback(
    (fromIdx: number, toIdx: number) => {
      if (
        fromIdx === toIdx ||
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= slides.length ||
        toIdx >= slides.length
      ) {
        return;
      }
      commitChange((next) => {
        const [item] = next.splice(fromIdx, 1);
        next.splice(toIdx, 0, item);
      });
      setActiveIdx(toIdx);
    },
    [commitChange, slides.length]
  );

  const moveSlide = (delta: -1 | 1) => {
    const target = activeIdx + delta;
    if (target < 0 || target >= slides.length) return;
    reorderSlide(activeIdx, target);
  };

  useImperativeHandle(
    ref,
    () => ({
      save: async (saveAsPath?: string) => {
        setSaving(true);
        setError(null);
        try {
          const payload: PptxSlideEdit[] = slides.map((s) => ({
            sourceIndex: s.sourceIndex,
            title: s.title,
            bodyParagraphs: s.bodyParagraphs,
            notes: s.notes,
            backgroundColor: s.backgroundColor,
          }));
          const res = await savePptx({ docId, slides: payload, saveAsPath });
          onDirtyChange(false);
          setUndoStack([]);
          setRedoStack([]);
          return res;
        } catch (err) {
          setError(formatError(err));
          return null;
        } finally {
          setSaving(false);
        }
      },
      nextMatch: () => jumpHit(1),
      prevMatch: () => jumpHit(-1),
      nextSlide: () => setActiveIdx((i) => Math.min(slides.length - 1, i + 1)),
      prevSlide: () => setActiveIdx((i) => Math.max(0, i - 1)),
      jumpToSlide: (slideNum1Based: number) => {
        if (slides.length <= 0) return;
        setActiveIdx(Math.min(slides.length - 1, Math.max(0, slideNum1Based - 1)));
      },
      reorderSlide,
      readSlideTexts: () => slides.map(slideText),
      getSlideCount: () => slides.length,
      zoomIn: () => setZoom((z) => Math.min(2.5, +(z + 0.15).toFixed(2))),
      zoomOut: () => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2))),
      resetZoom: () => setZoom(1),
      toggleThumbs: () => setThumbsOpen((v) => !v),
    }),
    [docId, slides, onDirtyChange, jumpHit, reorderSlide]
  );

  if (!current) {
    return <div className="pdf-loading">No slides found in this presentation.</div>;
  }

  return (
    <div className="pptx-shell">
      {presenting && (
        <dialog ref={dialog} className="pptx-present" aria-label="Slide presentation"
          onCancel={event => { event.preventDefault(); setPresenting(false); }}
          onKeyDown={event => {
            event.stopPropagation();
            if (event.key === "Escape") setPresenting(false);
            else if (event.key === "ArrowLeft") advance(-1);
            else if (event.key === "ArrowRight" || event.key === " ") advance(1);
            else return;
            event.preventDefault();
          }}>
          <div ref={stage} className="pptx-present-stage" onClick={() => advance(1)}>
            <div className="pptx-canvas" style={{
              aspectRatio: String(safeRatio),
              background: normalizeColor(current.backgroundColor),
              transform: `scale(${fit})`,
            }}>
              {renderSlideContent(current, false, "")}
            </div>
          </div>
          <div className="pptx-present-controls">
            <button type="button" disabled={activeIdx === 0} onClick={() => advance(-1)}>Prev</button>
            <span aria-live="polite">Slide {activeIdx + 1} of {slides.length}</span>
            <button type="button" disabled={activeIdx === slides.length - 1} onClick={() => advance(1)}>Next</button>
            <button type="button" onClick={() => setPresenting(false)}>Exit</button>
          </div>
        </dialog>
      )}
      <div className="editor-toolbar">
        <div className="toolbar-compact-group" role="group" aria-label="Slide navigation">
          <button
            className="mac-btn pill-tool"
            type="button"
            disabled={activeIdx <= 0}
            onClick={() => setActiveIdx((i) => i - 1)}
            aria-label="Previous slide"
            title="Previous slide"
          >
            <ChevronLeftIcon />
          </button>
          <span className="pdf-status">
            {activeIdx + 1} / {slides.length}
          </span>
          <button
            className="mac-btn pill-tool"
            type="button"
            disabled={activeIdx >= slides.length - 1}
            onClick={() => setActiveIdx((i) => i + 1)}
            aria-label="Next slide"
            title="Next slide"
          >
            <ChevronRightIcon />
          </button>
        </div>

        <span className="toolbar-spacer" />
        {saving && <span className="status-pill">Saving...</span>}
        <button
          className="mac-btn primary pill-tool"
          type="button"
          title="Present (Cmd+Shift+Enter or F5)"
          aria-keyshortcuts="Meta+Shift+Enter F5"
          onClick={() => setPresenting(true)}
        >
          Present
        </button>
        <div className="viewer-more-wrap">
          <button
            className={`mac-btn pill-tool ${moreOpen ? "active" : ""}`}
            type="button"
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            aria-label="More slide actions"
            title="More slide actions"
            onClick={() => setMoreOpen((v) => !v)}
          >
            <MoreHorizontalIcon />
          </button>
          {moreOpen && (
            <div className="viewer-more-menu" role="menu" aria-label="Slide actions">
              <button
                type="button"
                role="menuitem"
                className={`popover-item ${thumbsOpen ? "is-active" : ""}`}
                onClick={() => { setThumbsOpen((v) => !v); setMoreOpen(false); }}
              >
                <span>{thumbsOpen ? "Hide Slide Strip" : "Show Slide Strip"}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className={`popover-item ${notesOpen ? "is-active" : ""}`}
                onClick={() => { setNotesOpen((v) => !v); setMoreOpen(false); }}
              >
                <span>{notesOpen ? "Hide Speaker Notes" : "Show Speaker Notes"}</span>
              </button>
              <div className="popover-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="popover-item"
                onClick={() => { setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2))); }}
              >
                <span>Zoom Out ({Math.round(zoom * 100)}%)</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="popover-item"
                onClick={() => { setZoom((z) => Math.min(2.5, +(z + 0.15).toFixed(2))); }}
              >
                <span>Zoom In ({Math.round(zoom * 100)}%)</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="popover-item"
                onClick={() => { setZoom(1); setMoreOpen(false); }}
              >
                <span>Reset Zoom (100%)</span>
              </button>
              {editMode && (
                <>
                  <div className="popover-sep" role="separator" />
                  <button type="button" role="menuitem" className="popover-item" onClick={() => { addSlide(); setMoreOpen(false); }}>
                    <span>Add Slide</span>
                  </button>
                  <button type="button" role="menuitem" className="popover-item" disabled={slides.length <= 1} onClick={() => { deleteSlide(); setMoreOpen(false); }}>
                    <span>Delete Slide</span>
                  </button>
                  <button type="button" role="menuitem" className="popover-item" disabled={activeIdx <= 0} onClick={() => { moveSlide(-1); setMoreOpen(false); }}>
                    <span>Move Slide Up</span>
                  </button>
                  <button type="button" role="menuitem" className="popover-item" disabled={activeIdx >= slides.length - 1} onClick={() => { moveSlide(1); setMoreOpen(false); }}>
                    <span>Move Slide Down</span>
                  </button>
                  <button type="button" role="menuitem" className="popover-item" disabled={undoStack.length === 0} onClick={() => { handleUndo(); setMoreOpen(false); }}>
                    <span>Undo</span>
                  </button>
                  <button type="button" role="menuitem" className="popover-item" disabled={redoStack.length === 0} onClick={() => { handleRedo(); setMoreOpen(false); }}>
                    <span>Redo</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {error && <div className="viewer-inline-error">{error}</div>}

      <div className="pptx-body">
        {thumbsOpen && (
          <aside className="pptx-thumbs" aria-label="Slide thumbnails">
            {slides.map((s, idx) => (
              <button
                key={s.key}
                type="button"
                draggable
                className={`pptx-thumb-item ${idx === activeIdx ? "active" : ""} ${slideDrag?.overIdx === idx && slideDrag.side === "above" ? "drop-above" : ""} ${slideDrag?.overIdx === idx && slideDrag.side === "below" ? "drop-below" : ""}`}
                onClick={() => setActiveIdx(idx)}
                onDragStart={(e) => {
                  e.stopPropagation();
                  e.dataTransfer.setData("application/x-folio-pptx-slide", String(idx));
                  e.dataTransfer.effectAllowed = "move";
                  setSlideDrag({ fromIdx: idx, overIdx: idx, side: "below" });
                }}
                onDragOver={(e) => {
                  if (!slideDrag) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const side = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
                  if (slideDrag.overIdx !== idx || slideDrag.side !== side) {
                    setSlideDrag({ ...slideDrag, overIdx: idx, side });
                  }
                }}
                onDrop={(e) => {
                  if (!slideDrag) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const fromIdx = slideDrag.fromIdx;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const side = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
                  setSlideDrag(null);
                  if (fromIdx === idx) return;
                  let targetIdx = side === "above" ? idx : idx + 1;
                  if (fromIdx < targetIdx) targetIdx -= 1;
                  if (targetIdx !== fromIdx) {
                    reorderSlide(fromIdx, targetIdx);
                  }
                }}
                onDragEnd={() => setSlideDrag(null)}
              >
                <div
                  className="pptx-thumb-frame"
                  style={{
                    aspectRatio: String(safeRatio),
                    background: normalizeColor(s.backgroundColor),
                  }}
                >
                  {renderSlideContent(s, true, "")}
                </div>
                <span className="pptx-thumb-num">{idx + 1}</span>
              </button>
            ))}
          </aside>
        )}

        <div className="pptx-main">
          <div className="pptx-stage">
            <div
              className="pptx-canvas"
              data-doc-select-root="true"
              style={{
                aspectRatio: String(safeRatio),
                background: normalizeColor(current.backgroundColor),
                width: `${Math.round(960 * zoom)}px`,
                maxWidth: zoom <= 1 ? "100%" : "none",
              }}
            >
              {renderSlideContent(current, false, searchQuery)}
            </div>
          </div>

          {editMode && (
            <div className="pptx-inspector">
              <label className="pptx-field">
                <span className="drawer-label">Slide Title</span>
                <input
                  className="mac-search full"
                  value={current.title}
                  onChange={(e) => updateCurrentSlide({ title: e.target.value })}
                />
              </label>
              <label className="pptx-field">
                <span className="drawer-label">Body Paragraphs (one per line)</span>
                <textarea
                  className="drawer-code"
                  rows={4}
                  value={current.bodyParagraphs.join("\n")}
                  onChange={(e) =>
                    updateCurrentSlide({
                      bodyParagraphs: e.target.value.split("\n"),
                    })
                  }
                />
              </label>
              <div className="pptx-bg-row">
                <span className="drawer-label">Background</span>
                <div className="swatch-row">
                  {BG_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`color-dot ${
                        normalizeColor(current.backgroundColor).toUpperCase() === hex
                          ? "active"
                          : ""
                      }`}
                      style={{ background: hex }}
                      onClick={() => updateCurrentSlide({ backgroundColor: hex })}
                      title={hex}
                    />
                  ))}
                  <input
                    type="color"
                    value={
                      /^#[0-9a-fA-F]{6}$/.test(normalizeColor(current.backgroundColor))
                        ? normalizeColor(current.backgroundColor)
                        : "#FFFFFF"
                    }
                    onChange={(e) => updateCurrentSlide({ backgroundColor: e.target.value })}
                  />
                </div>
              </div>
            </div>
          )}

          {notesOpen && (
            <div className="pptx-notes-bar">
              <span className="drawer-label">Speaker Notes</span>
              {editMode ? (
                <textarea
                  className="pptx-notes-input"
                  rows={2}
                  value={current.notes}
                  onChange={(e) => updateCurrentSlide({ notes: e.target.value })}
                  placeholder="Add speaker notes..."
                />
              ) : (
                <p className="pptx-notes-text">
                  {current.notes
                    ? highlightText(current.notes, searchQuery)
                    : "No speaker notes for this slide."}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
