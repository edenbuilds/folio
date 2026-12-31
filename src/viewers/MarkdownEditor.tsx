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
import { CodeBlockIcon, RedoIcon, TableIcon, UndoIcon } from "../components/Icons";
import { saveMarkdown } from "../lib/ipc";
import { htmlToMarkdown, renderMarkdownPreviewHtml } from "../lib/markdownLite";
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
}

export const MarkdownEditor = forwardRef<EditorSaveHandle, Props>(function MarkdownEditor(
  { docId, initialMarkdown, initialHtml, onDirtyChange, onSavedContent },
  ref
) {
  const [mode, setMode] = useState<EditorMode>("wysiwyg");
  const [markdown, setMarkdown] = useState(initialMarkdown);
  const [wysiwygSeedHtml, setWysiwygSeedHtml] = useState(
    initialHtml || renderMarkdownPreviewHtml(initialMarkdown)
  );
  const [wysiwygHtml, setWysiwygHtml] = useState(wysiwygSeedHtml);
  const [history, setHistory] = useState<string[]>([initialMarkdown]);
  const [historyIdx, setHistoryIdx] = useState(0);

  const tiptapRef = useRef<EditorSaveHandle>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const wysiwygEditedRef = useRef(false);
  const markdownRef = useRef(markdown);
  const wysiwygHtmlRef = useRef(wysiwygHtml);
  markdownRef.current = markdown;
  wysiwygHtmlRef.current = wysiwygHtml;

  const markDirty = useCallback(
    (next: boolean) => {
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

  const modeControl = (
    <div className="editor-segmented" role="tablist" aria-label="Markdown editor mode">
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
  );

  if (mode === "wysiwyg") {
    return (
      <div className="md-editor-shell">
        <div className="md-wysiwyg-wrap">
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
              onDirtyChange={markDirty}
              onHtmlChange={(html) => {
                wysiwygEditedRef.current = true;
                setWysiwygHtml(html);
              }}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  return (
    <div className="md-editor-shell">
      <div className="editor-unified-bar" role="toolbar" aria-label="Markdown editor controls">
        <div className="editor-bar-left">{modeControl}</div>
        <div className="editor-bar-right">
          <button
            type="button"
            className="editor-icon-btn"
            onClick={undoRaw}
            disabled={historyIdx <= 0}
            aria-label="Undo"
            title="Undo (Cmd+Z)"
          >
            <UndoIcon size={15} />
          </button>
          <button
            type="button"
            className="editor-icon-btn"
            onClick={redoRaw}
            disabled={historyIdx >= history.length - 1}
            aria-label="Redo"
            title="Redo (Cmd+Shift+Z)"
          >
            <RedoIcon size={15} />
          </button>
          <span className="editor-bar-sep" aria-hidden="true" />
          <button
            type="button"
            className="editor-icon-btn"
            onClick={() =>
              insertSnippet("| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n| Value 1 | Value 2 | Value 3 |")
            }
            aria-label="Insert Table"
            title="Insert Table"
          >
            <TableIcon size={15} />
          </button>
          <button
            type="button"
            className="editor-icon-btn"
            onClick={() => insertSnippet("```\n\n```")}
            aria-label="Insert Code Block"
            title="Insert Code Block"
          >
            <CodeBlockIcon size={15} />
          </button>
          <span className="editor-bar-meta" aria-live="polite">
            {lineCount.toLocaleString()} {lineCount === 1 ? "line" : "lines"}
          </span>
        </div>
      </div>

      <div className="md-split-pane">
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
        <div className="md-preview-col">
          <RichHtmlViewer html={previewHtml} variant="markdown" />
        </div>
      </div>
    </div>
  );
});
