import { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { saveDocx } from "../lib/ipc";
import type { EditorSaveHandle } from "../types/document";

interface Props {
  docId?: string;
  initialHtml: string;
  saveMode?: "docx" | "external";
  onDirtyChange?: (dirty: boolean) => void;
  onHtmlChange?: (html: string) => void;
  onExit?: () => void;
  embedded?: boolean;
}

const TiptapEditor = forwardRef<EditorSaveHandle, Props>(function TiptapEditor(
  {
    docId,
    initialHtml,
    saveMode = "external",
    onDirtyChange,
    onHtmlChange,
    onExit,
    embedded = false,
  },
  ref
) {
  const [notice, setNotice] = useState<string | null>(null);
  const [, setSelectionTick] = useState(0);

  const editor = useEditor({
    extensions: [StarterKit],
    content: initialHtml,
    onUpdate: ({ editor: instance }) => {
      onDirtyChange?.(true);
      onHtmlChange?.(instance.getHTML());
    },
    onSelectionUpdate: () => {
      setSelectionTick((t) => t + 1);
    },
    onTransaction: () => {
      setSelectionTick((t) => t + 1);
    },
  });

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 2000);
    return () => clearTimeout(id);
  }, [notice]);

  useImperativeHandle(
    ref,
    () => ({
      save: async (saveAsPath?: string) => {
        if (!editor || saveMode !== "docx" || !docId) return null;
        const html = editor.getHTML();
        const res = await saveDocx({ docId, html, saveAsPath });
        onDirtyChange?.(false);
        return res;
      },
    }),
    [editor, saveMode, docId, onDirtyChange]
  );

  const copyJson = async () => {
    if (!editor) return;
    await navigator.clipboard.writeText(JSON.stringify(editor.getJSON(), null, 2));
    setNotice("Copied ProseMirror JSON tree.");
  };

  const copyHtml = async () => {
    if (!editor) return;
    await navigator.clipboard.writeText(editor.getHTML());
    setNotice("Copied HTML.");
  };

  const toolBtn = (
    label: string,
    active: boolean,
    onClick: () => void,
    disabled = false,
    title?: string
  ) => (
    <button
      className={`mac-btn pill-tool ${active ? "active" : ""}`}
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title ?? label}
    >
      {label}
    </button>
  );

  return (
    <div className={`tiptap-shell ${embedded ? "is-embedded" : ""}`}>
      <div className="editor-toolbar">
        {toolBtn(
          "H1",
          Boolean(editor?.isActive("heading", { level: 1 })),
          () => editor?.chain().focus().toggleHeading({ level: 1 }).run()
        )}
        {toolBtn(
          "H2",
          Boolean(editor?.isActive("heading", { level: 2 })),
          () => editor?.chain().focus().toggleHeading({ level: 2 }).run()
        )}
        {toolBtn(
          "H3",
          Boolean(editor?.isActive("heading", { level: 3 })),
          () => editor?.chain().focus().toggleHeading({ level: 3 }).run()
        )}
        <span className="toolbar-divider" />
        {toolBtn(
          "B",
          Boolean(editor?.isActive("bold")),
          () => editor?.chain().focus().toggleBold().run(),
          false,
          "Bold (Cmd+B)"
        )}
        {toolBtn(
          "I",
          Boolean(editor?.isActive("italic")),
          () => editor?.chain().focus().toggleItalic().run(),
          false,
          "Italic (Cmd+I)"
        )}
        {toolBtn(
          "S",
          Boolean(editor?.isActive("strike")),
          () => editor?.chain().focus().toggleStrike().run(),
          false,
          "Strikethrough"
        )}
        {toolBtn(
          "Code",
          Boolean(editor?.isActive("code")),
          () => editor?.chain().focus().toggleCode().run(),
          false,
          "Inline Code"
        )}
        <span className="toolbar-divider" />
        {toolBtn(
          "Bullet List",
          Boolean(editor?.isActive("bulletList")),
          () => editor?.chain().focus().toggleBulletList().run()
        )}
        {toolBtn(
          "Ordered List",
          Boolean(editor?.isActive("orderedList")),
          () => editor?.chain().focus().toggleOrderedList().run()
        )}
        {toolBtn(
          "Quote",
          Boolean(editor?.isActive("blockquote")),
          () => editor?.chain().focus().toggleBlockquote().run()
        )}
        <span className="toolbar-divider" />
        {toolBtn(
          "Undo",
          false,
          () => editor?.chain().focus().undo().run(),
          !editor?.can().undo(),
          "Undo (Cmd+Z)"
        )}
        {toolBtn(
          "Redo",
          false,
          () => editor?.chain().focus().redo().run(),
          !editor?.can().redo(),
          "Redo (Cmd+Shift+Z)"
        )}
        <span className="toolbar-spacer" />
        {!embedded && (
          <>
            <button className="mac-btn" type="button" onClick={() => void copyJson()}>
              Copy JSON
            </button>
            <button className="mac-btn" type="button" onClick={() => void copyHtml()}>
              Copy HTML
            </button>
          </>
        )}
        {onExit && (
          <button className="mac-btn primary" type="button" onClick={onExit}>
            Done
          </button>
        )}
      </div>
      {notice && <div className="drawer-hint tiptap-notice">{notice}</div>}
      <div className={`doc-prose tiptap-canvas ${saveMode === "docx" ? "docx-page docx-editor-page" : ""}`}>
        <EditorContent editor={editor} />
      </div>
    </div>
  );
});

export default TiptapEditor;
