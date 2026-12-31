import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useState,
} from "react";
import { formatError } from "../lib/format";
import { savePptx } from "../lib/ipc";
import type {
  EditorSaveHandle,
  PptxSlide,
  PptxSlideEdit,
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

function renderSlideContent(model: SlideModel, isThumb: boolean) {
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
                        {run.text}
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
                        <th key={cIdx}>{cell}</th>
                      ) : (
                        <td key={cIdx}>{cell}</td>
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
      <h2 className="pptx-simple-title">{model.title || "Untitled Slide"}</h2>
      <ul className="pptx-simple-body">
        {model.bodyParagraphs
          .filter((p) => p.trim().length > 0)
          .map((p, i) => (
            <li key={i}>{p}</li>
          ))}
      </ul>
    </div>
  );
}

const BG_SWATCHES = ["#FFFFFF", "#F1F2F6", "#DAD9FB", "#D2FC59", "#17161B", "#3760F9"];

interface Props {
  docId: string;
  initialSlides: PptxSlide[];
  aspectRatio: number;
  editMode: boolean;
  onDirtyChange: (dirty: boolean) => void;
}

export const PptxViewer = forwardRef<EditorSaveHandle, Props>(function PptxViewer(
  { docId, initialSlides, aspectRatio, editMode, onDirtyChange },
  ref
) {
  const [slides, setSlides] = useState<SlideModel[]>(() => initialSlides.map(slideToModel));
  const [activeIdx, setActiveIdx] = useState(0);
  const [notesOpen, setNotesOpen] = useState(true);
  const [undoStack, setUndoStack] = useState<SlideModel[][]>([]);
  const [redoStack, setRedoStack] = useState<SlideModel[][]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const safeRatio = aspectRatio > 0.3 && aspectRatio < 4 ? aspectRatio : 16 / 9;

  useEffect(() => {
    setSlides(initialSlides.map(slideToModel));
    setActiveIdx(0);
    setUndoStack([]);
    setRedoStack([]);
    onDirtyChange(false);
  }, [docId, initialSlides, onDirtyChange]);

  const current = slides[activeIdx] ?? slides[0];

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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (editMode && mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (!editMode) {
        if (e.key === "ArrowLeft" && activeIdx > 0) {
          e.preventDefault();
          setActiveIdx((i) => i - 1);
        } else if (
          (e.key === "ArrowRight" || e.key === " ") &&
          activeIdx < slides.length - 1
        ) {
          e.preventDefault();
          setActiveIdx((i) => i + 1);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editMode, activeIdx, slides.length, handleUndo, handleRedo]);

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

  const moveSlide = (delta: -1 | 1) => {
    const target = activeIdx + delta;
    if (target < 0 || target >= slides.length) return;
    commitChange((next) => {
      const [item] = next.splice(activeIdx, 1);
      next.splice(target, 0, item);
    });
    setActiveIdx(target);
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
    }),
    [docId, slides, onDirtyChange]
  );

  if (!current) {
    return <div className="pdf-loading">No slides found in this presentation.</div>;
  }

  return (
    <div className="pptx-shell">
      <div className="editor-toolbar">
        <button
          className="mac-btn pill-tool"
          type="button"
          disabled={activeIdx <= 0}
          onClick={() => setActiveIdx((i) => i - 1)}
        >
          Prev
        </button>
        <span className="pdf-status">
          {activeIdx + 1} / {slides.length}
        </span>
        <button
          className="mac-btn pill-tool"
          type="button"
          disabled={activeIdx >= slides.length - 1}
          onClick={() => setActiveIdx((i) => i + 1)}
        >
          Next
        </button>
        {editMode && (
          <>
            <span className="toolbar-divider" />
            <button className="mac-btn pill-tool" type="button" onClick={addSlide}>
              + Slide
            </button>
            <button
              className="mac-btn pill-tool"
              type="button"
              disabled={slides.length <= 1}
              onClick={deleteSlide}
            >
              Delete
            </button>
            <button
              className="mac-btn pill-tool"
              type="button"
              disabled={activeIdx <= 0}
              onClick={() => moveSlide(-1)}
            >
              Move Up
            </button>
            <button
              className="mac-btn pill-tool"
              type="button"
              disabled={activeIdx >= slides.length - 1}
              onClick={() => moveSlide(1)}
            >
              Move Down
            </button>
            <span className="toolbar-divider" />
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
          </>
        )}
        <span className="toolbar-spacer" />
        {saving && <span className="status-pill">Saving...</span>}
        <button
          className={`mac-btn pill-tool ${notesOpen ? "active" : ""}`}
          type="button"
          onClick={() => setNotesOpen((v) => !v)}
        >
          Notes
        </button>
      </div>

      {error && <div className="viewer-inline-error">{error}</div>}

      <div className="pptx-body">
        <aside className="pptx-thumbs" aria-label="Slide thumbnails">
          {slides.map((s, idx) => (
            <button
              key={s.key}
              type="button"
              className={`pptx-thumb-item ${idx === activeIdx ? "active" : ""}`}
              onClick={() => setActiveIdx(idx)}
            >
              <div
                className="pptx-thumb-frame"
                style={{
                  aspectRatio: String(safeRatio),
                  background: normalizeColor(s.backgroundColor),
                }}
              >
                {renderSlideContent(s, true)}
              </div>
              <span className="pptx-thumb-num">{idx + 1}</span>
            </button>
          ))}
        </aside>

        <div className="pptx-main">
          <div className="pptx-stage">
            <div
              className="pptx-canvas"
              style={{
                aspectRatio: String(safeRatio),
                background: normalizeColor(current.backgroundColor),
              }}
            >
              {renderSlideContent(current, false)}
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
                  {current.notes || "No speaker notes for this slide."}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
