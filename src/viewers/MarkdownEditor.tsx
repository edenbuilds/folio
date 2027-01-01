import {
  forwardRef,
  lazy,
  Suspense,
  useCallback,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { RewriteDiff } from "../components/FolioMotionKit";
import { CodeBlockIcon, MoreHorizontalIcon, RedoIcon, TableIcon, UndoIcon } from "../components/Icons";
import { saveMarkdown } from "../lib/ipc";
import {
  htmlToMarkdown,
  normalizeMarkdownHtmlForTiptap,
  renderMarkdownPreviewHtml,
} from "../lib/markdownLite";
import type { EditorInspectorActions, EditorInspectorState } from "../lib/editorInspector";
import type { EditorSaveHandle } from "../types/document";
import { RichHtmlViewer } from "./RichHtmlViewer";

const TiptapEditor = lazy(() => import("./TiptapEditor"));

type EditorMode = "wysiwyg" | "split";

interface Props {
  docId: string;
  initialMarkdown: string;
  initialHtml: string;
  onDirtyChange: (dirty: boolean) => void;
  onSavedContent: (markdown: string, html: string) => void;
  onInspectorChange?: (
    state: EditorInspectorState | null,
    actions: EditorInspectorActions | null
  ) => void;
}

export const MarkdownEditor = forwardRef<EditorSaveHandle, Props>(function MarkdownEditor(
  { docId, initialMarkdown, initialHtml, onDirtyChange, onSavedContent, onInspectorChange },
  ref
) {
  const [mode, setMode] = useState<EditorMode>("wysiwyg");
  const [savedMarkdown, setSavedMarkdown] = useState(initialMarkdown);
  const [markdown, setMarkdown] = useState(initialMarkdown);
  const [isDirty, setIsDirty] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [splitMoreOpen, setSplitMoreOpen] = useState(false);
  const [wysiwygSeedHtml, setWysiwygSeedHtml] = useState(() =>
    initialHtml
      ? normalizeMarkdownHtmlForTiptap(initialHtml)
      : renderMarkdownPreviewHtml(initialMarkdown)
  );
  const [wysiwygHtml, setWysiwygHtml] = useState(wysiwygSeedHtml);
  const [wysiwygKey, setWysiwygKey] = useState(0);
  const [history, setHistory] = useState<string[]>([initialMarkdown]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [draggingSplit, setDraggingSplit] = useState(false);

  const tiptapRef = useRef<EditorSaveHandle>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const splitPaneRef = useRef<HTMLDivElement>(null);
  const wysiwygEditedRef = useRef(false);
  const markdownRef = useRef(markdown);
  const wysiwygHtmlRef = useRef(wysiwygHtml);
  markdownRef.current = markdown;
  wysiwygHtmlRef.current = wysiwygHtml;

  const markDirty = useCallback(
    (next: boolean) => {
      setIsDirty(next);
      if (!next) setShowDiff(false);
      onDirtyChange(next);
    },
    [onDirtyChange]
  );

  const handleRevert = useCallback(() => {
    const html = renderMarkdownPreviewHtml(savedMarkdown);
    wysiwygEditedRef.current = false;
    setMarkdown(savedMarkdown);
    setWysiwygSeedHtml(html);
    setWysiwygHtml(html);
    setWysiwygKey((k) => k + 1);
    setHistory([savedMarkdown]);
    setHistoryIdx(0);
    setShowDiff(false);
    setIsDirty(false);
    onDirtyChange(false);
  }, [savedMarkdown, onDirtyChange]);

  const commitMarkdown = useCallback(
    (next: string) => {
      setMarkdown(next);
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIdx + 1);
        if (sliced[sliced.length - 1] === next) return prev;
        const appended = [...sliced, next].slice(-100);
        setHistoryIdx(appended.length - 1);
        return appended;
      });
      markDirty(true);
    },
    [historyIdx, markDirty]
  );

  const undoRaw = useCallback(() => {
    if (historyIdx <= 0) return;
    const nextIdx = historyIdx - 1;
    setHistoryIdx(nextIdx);
    setMarkdown(history[nextIdx]);
    markDirty(history[nextIdx] !== savedMarkdown);
  }, [history, historyIdx, savedMarkdown, markDirty]);

  const redoRaw = useCallback(() => {
    if (historyIdx >= history.length - 1) return;
    const nextIdx = historyIdx + 1;
    setHistoryIdx(nextIdx);
    setMarkdown(history[nextIdx]);
    markDirty(history[nextIdx] !== savedMarkdown);
  }, [history, historyIdx, savedMarkdown, markDirty]);

  const insertSnippet = useCallback(
    (snippet: string) => {
      const el = textareaRef.current;
      const current = markdownRef.current;
      if (!el) {
        commitMarkdown(`${current}\n\n${snippet}`);
        return;
      }
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const prefix = start > 0 && current[start - 1] !== "\n" ? "\n\n" : "";
      const suffix = end < current.length && current[end] !== "\n" ? "\n\n" : "";
      const updated = `${current.slice(0, start)}${prefix}${snippet}${suffix}${current.slice(end)}`;
      commitMarkdown(updated);
      const nextPos = start + prefix.length + snippet.length;
      requestAnimationFrame(() => {
        el.focus();
        el.selectionStart = el.selectionEnd = nextPos;
      });
    },
    [commitMarkdown]
  );

  const switchMode = useCallback(
    (nextMode: EditorMode) => {
      if (nextMode === mode) return;
      if (nextMode === "wysiwyg") {
        const html = renderMarkdownPreviewHtml(markdownRef.current);
        wysiwygEditedRef.current = false;
        setWysiwygSeedHtml(html);
        setWysiwygHtml(html);
      } else if (wysiwygEditedRef.current) {
        const converted = htmlToMarkdown(wysiwygHtmlRef.current);
        if (converted.trim() !== markdownRef.current.trim()) {
          commitMarkdown(converted);
        }
        wysiwygEditedRef.current = false;
      }
      setMode(nextMode);
    },
    [mode, commitMarkdown]
  );

  const previewHtml = useMemo(() => renderMarkdownPreviewHtml(markdown), [markdown]);
  const lineCount = useMemo(() => markdown.split("\n").length, [markdown]);
  const currentDraftMarkdown = useMemo(() => {
    if (mode === "wysiwyg" && wysiwygEditedRef.current) {
      return htmlToMarkdown(wysiwygHtml);
    }
    return markdown;
  }, [mode, markdown, wysiwygHtml]);

  const diffButton = isDirty ? (
    <button
      type="button"
      className={`editor-diff-toggle ${showDiff ? "is-active" : ""}`}
      aria-pressed={showDiff}
      onClick={() => setShowDiff((v) => !v)}
      title="Compare current draft with saved file"
    >
      Diff
    </button>
  ) : null;

  useImperativeHandle(
    ref,
    () => ({
      save: async (saveAsPath?: string) => {
        const finalMarkdown =
          mode === "wysiwyg" && wysiwygEditedRef.current
            ? htmlToMarkdown(wysiwygHtmlRef.current)
            : markdownRef.current;
        const res = await saveMarkdown({
          docId,
          markdown: finalMarkdown,
          saveAsPath,
        });
        const nextHtml = renderMarkdownPreviewHtml(finalMarkdown);
        wysiwygEditedRef.current = false;
        setSavedMarkdown(finalMarkdown);
        setMarkdown(finalMarkdown);
        setWysiwygHtml(nextHtml);
        markDirty(false);
        onSavedContent(finalMarkdown, nextHtml);
        return res;
      },
    }),
    [docId, mode, markDirty, onSavedContent]
  );

  const handleTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) redoRaw();
      else undoRaw();
      return;
    }
    if (mod && e.key.toLowerCase() === "y") {
      e.preventDefault();
      redoRaw();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const updated = `${markdown.slice(0, start)}  ${markdown.slice(end)}`;
      commitMarkdown(updated);
      requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  };

  const handleSplitPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingSplit(true);
  };

  const handleSplitPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingSplit) return;
    const rect = splitPaneRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const next = (e.clientX - rect.left) / rect.width;
    setSplitRatio(Math.min(0.75, Math.max(0.25, next)));
  };

  const handleSplitPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingSplit) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    setDraggingSplit(false);
  };

  const modeControl = (
    <div className="editor-segmented-slot" aria-hidden="true" />
  );

  const persistentModeSwitch = (
    <div className="editor-segmented editor-segmented-persistent" role="tablist" aria-label="Markdown editor mode">
      <div className="seg-track seg-track-2">
        <span
          className="seg-thumb editor-seg-thumb"
          aria-hidden="true"
          style={{ transform: `translateX(${mode === "split" ? 100 : 0}%)` }}
        />
        <button
          type="button"
          role="tab"
          aria-selected={mode === "wysiwyg"}
          className={`editor-seg-btn ${mode === "wysiwyg" ? "is-active" : ""}`}
          onClick={() => switchMode("wysiwyg")}
        >
          Rich
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "split"}
          className={`editor-seg-btn ${mode === "split" ? "is-active" : ""}`}
          onClick={() => switchMode("split")}
        >
          Split
        </button>
      </div>
    </div>
  );

  return (
    <div className="md-editor-shell">
      {persistentModeSwitch}
      {showDiff && (
        <RewriteDiff
          original={savedMarkdown}
          modified={currentDraftMarkdown}
          title="Unsaved Markdown Changes"
          originalLabel="Saved"
          modifiedLabel="Draft"
          acceptLabel="Keep Draft"
          revertLabel="Revert Changes"
          onAccept={() => setShowDiff(false)}
          onRevert={handleRevert}
        />
      )}
      {mode === "wysiwyg" ? (
        <div className="md-wysiwyg-wrap mode-stage" key={`md-wysiwyg-${wysiwygKey}`}>
          <Suspense
            fallback={
              <div className="tiptap-shell is-embedded">
                <div className="editor-unified-bar">
                  <div className="editor-bar-left">{modeControl}</div>
                </div>
                <div className="pdf-loading md-loading-pad">Loading rich editor...</div>
              </div>
            }
          >
            <TiptapEditor
              ref={tiptapRef}
              initialHtml={wysiwygSeedHtml}
              saveMode="external"
              embedded
              leadingControl={modeControl}
              extraRightControl={diffButton}
              onDirtyChange={markDirty}
              onHtmlChange={(html) => {
                wysiwygEditedRef.current = true;
                setWysiwygHtml(html);
              }}
              onInspectorChange={onInspectorChange}
            />
          </Suspense>
        </div>
      ) : (
        <div className="md-split-stage mode-stage" key="md-split">
          <div className="editor-unified-bar" role="toolbar" aria-label="Markdown editor controls">
            <div className="editor-bar-left">{modeControl}</div>
            <div className="editor-bar-right">
              <div className="viewer-more-wrap">
                <button
                  type="button"
                  className={`editor-icon-btn ${splitMoreOpen ? "is-active" : ""}`}
                  aria-haspopup="menu"
                  aria-expanded={splitMoreOpen}
                  aria-label="More Markdown actions"
                  title="More Markdown actions"
                  onClick={() => setSplitMoreOpen((v) => !v)}
                >
                  <MoreHorizontalIcon />
                </button>
                {splitMoreOpen && (
                  <div className="viewer-more-menu" role="menu" aria-label="Markdown actions">
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-item"
                      disabled={historyIdx <= 0}
                      onClick={() => { undoRaw(); setSplitMoreOpen(false); }}
                    >
                      <UndoIcon />
                      <span>Undo</span>
                      <kbd className="popover-kbd">Cmd+Z</kbd>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-item"
                      disabled={historyIdx >= history.length - 1}
                      onClick={() => { redoRaw(); setSplitMoreOpen(false); }}
                    >
                      <RedoIcon />
                      <span>Redo</span>
                      <kbd className="popover-kbd">Cmd+Shift+Z</kbd>
                    </button>
                    <div className="popover-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-item"
                      onClick={() => {
                        insertSnippet("| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n| Value 1 | Value 2 | Value 3 |");
                        setSplitMoreOpen(false);
                      }}
                    >
                      <TableIcon />
                      <span>Insert Table</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-item"
                      onClick={() => {
                        insertSnippet("```\n\n```");
                        setSplitMoreOpen(false);
                      }}
                    >
                      <CodeBlockIcon />
                      <span>Insert Code Block</span>
                    </button>
                    {isDirty && (
                      <>
                        <div className="popover-sep" role="separator" />
                        <button
                          type="button"
                          role="menuitem"
                          className={`popover-item ${showDiff ? "is-active" : ""}`}
                          onClick={() => {
                            setShowDiff((v) => !v);
                            setSplitMoreOpen(false);
                          }}
                        >
                          <span>{showDiff ? "Hide Diff" : "View Unsaved Diff"}</span>
                        </button>
                      </>
                    )}
                    <div className="popover-sep" role="separator" />
                    <div className="viewer-more-menu-label">
                      {lineCount.toLocaleString()} {lineCount === 1 ? "line" : "lines"}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div
            ref={splitPaneRef}
            className={`md-split-pane ${draggingSplit ? "is-dragging" : ""}`}
            style={{
              gridTemplateColumns: `minmax(0, ${splitRatio}fr) 1px minmax(0, ${1 - splitRatio}fr)`,
            }}
          >
            <div className="md-raw-col">
              <textarea
                ref={textareaRef}
                className="md-raw-textarea"
                value={markdown}
                onChange={(e) => commitMarkdown(e.target.value)}
                onKeyDown={handleTextareaKeyDown}
                spellCheck={false}
                aria-label="Raw Markdown source"
              />
            </div>
            <div
              className={`pane-divider md-split-divider ${draggingSplit ? "is-dragging" : ""}`}
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="Resize Markdown split pane"
              aria-valuemin={25}
              aria-valuemax={75}
              aria-valuenow={Math.round(splitRatio * 100)}
              title="Drag to resize, double-click to reset 50/50"
              onDoubleClick={() => setSplitRatio(0.5)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  setSplitRatio((r) => Math.max(0.25, r - 0.03));
                } else if (e.key === "ArrowRight") {
                  e.preventDefault();
                  setSplitRatio((r) => Math.min(0.75, r + 0.03));
                }
              }}
              onPointerDown={handleSplitPointerDown}
              onPointerMove={handleSplitPointerMove}
              onPointerUp={handleSplitPointerUp}
              onPointerCancel={handleSplitPointerUp}
            />
            <div className="md-preview-col">
              <RichHtmlViewer html={previewHtml} variant="markdown" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
