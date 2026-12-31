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
import { saveMarkdown } from "../lib/ipc";
import { htmlToMarkdown, renderMarkdownPreviewHtml } from "../lib/markdownLite";
import type { EditorSaveHandle } from "../types/document";
import { RichHtmlViewer } from "./RichHtmlViewer";

const TiptapEditor = lazy(() => import("./TiptapEditor"));

type EditorMode = "split" | "wysiwyg";

interface Props {
  docId: string;
  initialMarkdown: string;
  initialHtml: string;
  onDirtyChange: (dirty: boolean) => void;
  onSavedContent: (markdown: string, html: string) => void;
}

export const MarkdownEditor = forwardRef<EditorSaveHandle, Props>(function MarkdownEditor(
  { docId, initialMarkdown, initialHtml, onDirtyChange, onSavedContent },
  ref
) {
  const [mode, setMode] = useState<EditorMode>("split");
  const [markdown, setMarkdown] = useState(initialMarkdown);
  const [wysiwygSeedHtml, setWysiwygSeedHtml] = useState(
    initialHtml || renderMarkdownPreviewHtml(initialMarkdown)
  );
  const [wysiwygHtml, setWysiwygHtml] = useState(wysiwygSeedHtml);
  const [history, setHistory] = useState<string[]>([initialMarkdown]);
  const [historyIdx, setHistoryIdx] = useState(0);
  const [dirty, setDirty] = useState(false);

  const tiptapRef = useRef<EditorSaveHandle>(null);

  const markDirty = useCallback(
    (next: boolean) => {
      setDirty(next);
      onDirtyChange(next);
    },
    [onDirtyChange]
  );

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
    markDirty(history[nextIdx] !== initialMarkdown);
  }, [history, historyIdx, initialMarkdown, markDirty]);

  const redoRaw = useCallback(() => {
    if (historyIdx >= history.length - 1) return;
    const nextIdx = historyIdx + 1;
    setHistoryIdx(nextIdx);
    setMarkdown(history[nextIdx]);
    markDirty(history[nextIdx] !== initialMarkdown);
  }, [history, historyIdx, initialMarkdown, markDirty]);

  const switchMode = useCallback(
    (nextMode: EditorMode) => {
      if (nextMode === mode) return;
      if (nextMode === "wysiwyg") {
        const html = renderMarkdownPreviewHtml(markdown);
        setWysiwygSeedHtml(html);
        setWysiwygHtml(html);
      } else {
        const converted = htmlToMarkdown(wysiwygHtml);
        if (converted.trim() !== markdown.trim()) {
          commitMarkdown(converted);
        }
      }
      setMode(nextMode);
    },
    [mode, markdown, wysiwygHtml, commitMarkdown]
  );

  const previewHtml = useMemo(() => renderMarkdownPreviewHtml(markdown), [markdown]);

  useImperativeHandle(
    ref,
    () => ({
      save: async (saveAsPath?: string) => {
        const finalMarkdown = mode === "wysiwyg" ? htmlToMarkdown(wysiwygHtml) : markdown;
        const res = await saveMarkdown({
          docId,
          markdown: finalMarkdown,
          saveAsPath,
        });
        const nextHtml = renderMarkdownPreviewHtml(finalMarkdown);
        setMarkdown(finalMarkdown);
        setWysiwygHtml(nextHtml);
        markDirty(false);
        onSavedContent(finalMarkdown, nextHtml);
        return res;
      },
    }),
    [docId, markdown, mode, wysiwygHtml, markDirty, onSavedContent]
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

  return (
    <div className="md-editor-shell">
      <div className="editor-toolbar">
        <div className="segmented-toggle" role="tablist" aria-label="Markdown editor mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "split"}
            className={`mac-btn pill-tool ${mode === "split" ? "active" : ""}`}
            onClick={() => switchMode("split")}
          >
            Split Markdown
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "wysiwyg"}
            className={`mac-btn pill-tool ${mode === "wysiwyg" ? "active" : ""}`}
            onClick={() => switchMode("wysiwyg")}
          >
            Rich WYSIWYG
          </button>
        </div>
        {mode === "split" && (
          <>
            <span className="toolbar-divider" />
            <button
              className="mac-btn pill-tool"
              type="button"
              onClick={undoRaw}
              disabled={historyIdx <= 0}
              title="Undo (Cmd+Z)"
            >
              Undo
            </button>
            <button
              className="mac-btn pill-tool"
              type="button"
              onClick={redoRaw}
              disabled={historyIdx >= history.length - 1}
              title="Redo (Cmd+Shift+Z)"
            >
              Redo
            </button>
          </>
        )}
        <span className="toolbar-spacer" />
        <span className="status-pill">
          {dirty ? "Unsaved changes" : `${markdown.split("\n").length} lines`}
        </span>
      </div>

      {mode === "split" ? (
        <div className="md-split-pane">
          <div className="md-raw-col">
            <textarea
              className="md-raw-textarea"
              value={markdown}
              onChange={(e) => commitMarkdown(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              spellCheck={false}
              aria-label="Raw Markdown source"
            />
          </div>
          <div className="md-preview-col">
            <RichHtmlViewer html={previewHtml} variant="markdown" />
          </div>
        </div>
      ) : (
        <div className="md-wysiwyg-wrap">
          <Suspense fallback={<div className="pdf-loading">Loading rich editor...</div>}>
            <TiptapEditor
              ref={tiptapRef}
              initialHtml={wysiwygSeedHtml}
              saveMode="external"
              embedded
              onDirtyChange={markDirty}
              onHtmlChange={(html) => {
                setWysiwygHtml(html);
              }}
            />
          </Suspense>
        </div>
      )}
    </div>
  );
});
