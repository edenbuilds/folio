import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useState } from "react";

interface Props {
  initialHtml: string;
  onExit: () => void;
}

/**
 * Lazy-loaded headless Tiptap editor (Slice 3).
 * Never loaded on cold start; operates on an in-memory draft copy so Folio's
 * read-only App Sandbox guarantee stays intact.
 */
export default function TiptapEditor({ initialHtml, onExit }: Props) {
  const [notice, setNotice] = useState<string | null>(null);
  const editor = useEditor({
    extensions: [StarterKit],
    content: initialHtml,
  });

  const copyJson = async () => {
    if (!editor) return;
    await navigator.clipboard.writeText(JSON.stringify(editor.getJSON(), null, 2));
    setNotice("Copied ProseMirror JSON tree.");
  };

  const copyHtml = async () => {
    if (!editor) return;
    await navigator.clipboard.writeText(editor.getHTML());
    setNotice("Copied draft HTML.");
  };

  return (
    <div className="tiptap-shell">
      <div className="pdf-controls">
        <button
          className="mac-btn"
          type="button"
          onClick={() => editor?.chain().focus().toggleBold().run()}
        >
          Bold
        </button>
        <button
          className="mac-btn"
          type="button"
          onClick={() => editor?.chain().focus().toggleItalic().run()}
        >
          Italic
        </button>
        <button
          className="mac-btn"
          type="button"
          onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          H2
        </button>
        <button
          className="mac-btn"
          type="button"
          onClick={() => editor?.chain().focus().toggleBulletList().run()}
        >
          List
        </button>
        <span className="toolbar-spacer" />
        <button className="mac-btn" type="button" onClick={() => void copyJson()}>
          Copy JSON
        </button>
        <button className="mac-btn" type="button" onClick={() => void copyHtml()}>
          Copy HTML
        </button>
        <button className="mac-btn primary" type="button" onClick={onExit}>
          Done
        </button>
      </div>
      {notice && <div className="drawer-hint tiptap-notice">{notice}</div>}
      <div className="doc-prose tiptap-canvas">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
