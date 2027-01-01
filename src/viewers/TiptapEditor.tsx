import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import StarterKit from "@tiptap/starter-kit";
import { RewriteDiff } from "../components/FolioMotionKit";
import {
  BoldIcon,
  CodeBlockIcon,
  DividerIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  InlineCodeIcon,
  ItalicIcon,
  ListBulletIcon,
  ListOrderedIcon,
  QuoteIcon,
  RedoIcon,
  StrikeIcon,
  TableIcon,
  UndoIcon,
} from "../components/Icons";
import { saveDocx } from "../lib/ipc";
import type { EditorSaveHandle } from "../types/document";

interface Props {
  docId?: string;
  initialHtml: string;
  saveMode?: "docx" | "external";
  onDirtyChange?: (dirty: boolean) => void;
  onHtmlChange?: (html: string) => void;
  onSavedHtml?: (html: string) => void;
  onExit?: () => void;
  embedded?: boolean;
  leadingControl?: ReactNode;
  extraRightControl?: ReactNode;
}

interface SlashCommandItem {
  id: string;
  label: string;
  description: string;
  keywords: string[];
  icon: ReactNode;
  run: (editor: Editor, range: { from: number; to: number }) => void;
}

interface SlashMenuState {
  open: boolean;
  query: string;
  range: { from: number; to: number };
  left: number;
  top: number;
  activeIndex: number;
}

const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: "h1",
    label: "Heading 1",
    description: "Large section title",
    keywords: ["h1", "heading", "title"],
    icon: <Heading1Icon size={14} />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHeading({ level: 1 }).run();
    },
  },
  {
    id: "h2",
    label: "Heading 2",
    description: "Medium section heading",
    keywords: ["h2", "heading", "subtitle"],
    icon: <Heading2Icon size={14} />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHeading({ level: 2 }).run();
    },
  },
  {
    id: "h3",
    label: "Heading 3",
    description: "Small subsection heading",
    keywords: ["h3", "heading", "sub"],
    icon: <Heading3Icon size={14} />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHeading({ level: 3 }).run();
    },
  },
  {
    id: "bullet",
    label: "Bullet List",
    description: "Unordered list item",
    keywords: ["ul", "bullet", "list"],
    icon: <ListBulletIcon size={14} />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleBulletList().run();
    },
  },
  {
    id: "ordered",
    label: "Ordered List",
    description: "Numbered list item",
    keywords: ["ol", "ordered", "number", "list"],
    icon: <ListOrderedIcon size={14} />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleOrderedList().run();
    },
  },
  {
    id: "quote",
    label: "Quote",
    description: "Blockquote callout",
    keywords: ["blockquote", "quote", "cite"],
    icon: <QuoteIcon size={14} />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleBlockquote().run();
    },
  },
  {
    id: "code",
    label: "Code Block",
    description: "Monospace code snippet",
    keywords: ["code", "pre", "fence", "snippet"],
    icon: <CodeBlockIcon size={14} />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleCodeBlock().run();
    },
  },
  {
    id: "table",
    label: "Table",
    description: "3 x 3 editable table",
    keywords: ["table", "grid", "rows", "columns"],
    icon: <TableIcon size={14} />,
    run: (editor, range) => {
      editor
        .chain()
        .focus()
        .deleteRange(range)
        .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
        .run();
    },
  },
  {
    id: "divider",
    label: "Divider",
    description: "Horizontal rule",
    keywords: ["hr", "divider", "rule", "line"],
    icon: <DividerIcon size={14} />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHorizontalRule().run();
    },
  },
];

const INITIAL_SLASH_STATE: SlashMenuState = {
  open: false,
  query: "",
  range: { from: 0, to: 0 },
  left: 0,
  top: 0,
  activeIndex: 0,
};

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function findSlashMatch(editor: Editor): { query: string; from: number; to: number } | null {
  const { selection } = editor.state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if ($from.parent.type.name === "codeBlock") return null;

  const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\0");
  // Trigger only when `/` is at the start of a line/block or preceded by whitespace.
  const match = textBefore.match(/(?:^|\s)\/([^\s/]*)$/);
  if (!match) return null;

  const query = match[1];
  const from = $from.pos - query.length - 1;
  const to = $from.pos;
  return { query, from, to };
}

const TiptapEditor = forwardRef<EditorSaveHandle, Props>(function TiptapEditor(
  {
    docId,
    initialHtml,
    saveMode = "external",
    onDirtyChange,
    onHtmlChange,
    onSavedHtml,
    embedded = false,
    leadingControl,
    extraRightControl,
  },
  ref
) {
  const shellRef = useRef<HTMLDivElement>(null);
  const slashStateRef = useRef<SlashMenuState>(INITIAL_SLASH_STATE);
  const filteredCommandsRef = useRef<SlashCommandItem[]>(SLASH_COMMANDS);
  const editorRef = useRef<Editor | null>(null);

  const [slashState, setSlashState] = useState<SlashMenuState>(INITIAL_SLASH_STATE);
  const [wordCount, setWordCount] = useState(0);
  const [isDirty, setIsDirty] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [savedHtml, setSavedHtml] = useState(initialHtml);
  const [savedText, setSavedText] = useState("");
  const [draftText, setDraftText] = useState("");
  const [, setSelectionTick] = useState(0);

  const updateSlash = useCallback((next: SlashMenuState) => {
    slashStateRef.current = next;
    setSlashState(next);
  }, []);

  const closeSlash = useCallback(() => {
    if (!slashStateRef.current.open) return;
    updateSlash(INITIAL_SLASH_STATE);
  }, [updateSlash]);

  const filteredCommands = useMemo(() => {
    const q = slashState.query.trim().toLowerCase();
    if (!q) return SLASH_COMMANDS;
    return SLASH_COMMANDS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.includes(q))
    );
  }, [slashState.query]);

  filteredCommandsRef.current = filteredCommands;

  const executeSlashItem = useCallback(
    (item: SlashCommandItem) => {
      const instance = editorRef.current;
      const current = slashStateRef.current;
      if (!instance || !current.open) return;
      closeSlash();
      item.run(instance, current.range);
    },
    [closeSlash]
  );

  const syncSlashFromEditor = useCallback(
    (instance: Editor) => {
      const match = findSlashMatch(instance);
      const container = shellRef.current;
      if (!match || !container) {
        closeSlash();
        return;
      }
      const coords = instance.view.coordsAtPos(match.from);
      const rect = container.getBoundingClientRect();
      const menuWidth = 236;
      const rawLeft = coords.left - rect.left;
      const left = Math.max(12, Math.min(rawLeft, rect.width - menuWidth - 12));
      const top = Math.max(44, coords.bottom - rect.top + 6);
      const prev = slashStateRef.current;
      const queryChanged = prev.query !== match.query;
      updateSlash({
        open: true,
        query: match.query,
        range: { from: match.from, to: match.to },
        left,
        top,
        activeIndex: queryChanged ? 0 : prev.activeIndex,
      });
    },
    [closeSlash, updateSlash]
  );

  const editor = useEditor({
    extensions: [
      StarterKit,
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
    ],
    content: initialHtml,
    editorProps: {
      handleKeyDown: (_view, event) => {
        const current = slashStateRef.current;
        if (!current.open) return false;
        const items = filteredCommandsRef.current;

        if (event.key === "Escape") {
          event.preventDefault();
          closeSlash();
          return true;
        }
        if (event.key === "ArrowDown") {
          event.preventDefault();
          if (items.length === 0) return true;
          updateSlash({
            ...current,
            activeIndex: (current.activeIndex + 1) % items.length,
          });
          return true;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          if (items.length === 0) return true;
          updateSlash({
            ...current,
            activeIndex: (current.activeIndex - 1 + items.length) % items.length,
          });
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          if (items.length > 0) {
            event.preventDefault();
            const chosen = items[Math.min(current.activeIndex, items.length - 1)];
            executeSlashItem(chosen);
            return true;
          }
          closeSlash();
        }
        return false;
      },
    },
    onCreate: ({ editor: instance }) => {
      editorRef.current = instance;
      const text = instance.getText();
      setSavedText(text);
      setDraftText(text);
      setWordCount(countWords(text));
    },
    onUpdate: ({ editor: instance }) => {
      const text = instance.getText();
      setDraftText(text);
      setWordCount(countWords(text));
      setIsDirty(true);
      onDirtyChange?.(true);
      onHtmlChange?.(instance.getHTML());
      syncSlashFromEditor(instance);
    },
    onSelectionUpdate: ({ editor: instance }) => {
      setSelectionTick((t) => t + 1);
      syncSlashFromEditor(instance);
    },
    onTransaction: () => {
      setSelectionTick((t) => t + 1);
    },
  });

  useEffect(() => {
    editorRef.current = editor ?? null;
    if (editor) {
      setWordCount(countWords(editor.getText()));
    }
  }, [editor]);

  useEffect(() => {
    if (!slashState.open) return;
    const onPointerDown = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest(".slash-menu")) return;
      closeSlash();
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [slashState.open, closeSlash]);

  useImperativeHandle(
    ref,
    () => ({
      save: async (saveAsPath?: string) => {
        if (!editor || saveMode !== "docx" || !docId) return null;
        const html = editor.getHTML();
        const res = await saveDocx({ docId, html, saveAsPath });
        const text = editor.getText();
        setSavedHtml(html);
        setSavedText(text);
        setDraftText(text);
        setIsDirty(false);
        setShowDiff(false);
        onDirtyChange?.(false);
        onSavedHtml?.(html);
        return res;
      },
    }),
    [editor, saveMode, docId, onDirtyChange, onSavedHtml]
  );

  const insertTable = () => {
    editor
      ?.chain()
      .focus()
      .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
      .run();
  };

  const toggleCodeBlock = () => {
    editor?.chain().focus().toggleCodeBlock().run();
  };

  const handleRevert = () => {
    if (!editor) return;
    editor.commands.setContent(savedHtml, { emitUpdate: false });
    const text = editor.getText();
    setDraftText(text);
    setWordCount(countWords(text));
    setIsDirty(false);
    setShowDiff(false);
    onDirtyChange?.(false);
  };

  const activeClampedIndex =
    filteredCommands.length > 0
      ? Math.min(slashState.activeIndex, filteredCommands.length - 1)
      : 0;

  return (
    <div ref={shellRef} className={`tiptap-shell ${embedded ? "is-embedded" : ""}`}>
      <div className="editor-unified-bar" role="toolbar" aria-label="Editor controls">
        <div className="editor-bar-left">{leadingControl}</div>
        <div className="editor-bar-right">
          {extraRightControl ?? (
            !embedded && isDirty ? (
              <button
                type="button"
                className={`editor-diff-toggle ${showDiff ? "is-active" : ""}`}
                aria-pressed={showDiff}
                onClick={() => setShowDiff((v) => !v)}
                title="Compare current draft with saved document"
              >
                Diff
              </button>
            ) : null
          )}
          <button
            type="button"
            className="editor-icon-btn"
            onClick={() => editor?.chain().focus().undo().run()}
            disabled={!editor?.can().undo()}
            aria-label="Undo"
            title="Undo (Cmd+Z)"
          >
            <UndoIcon size={15} />
          </button>
          <button
            type="button"
            className="editor-icon-btn"
            onClick={() => editor?.chain().focus().redo().run()}
            disabled={!editor?.can().redo()}
            aria-label="Redo"
            title="Redo (Cmd+Shift+Z)"
          >
            <RedoIcon size={15} />
          </button>
          <span className="editor-bar-sep" aria-hidden="true" />
          <button
            type="button"
            className={`editor-icon-btn ${editor?.isActive("table") ? "is-active" : ""}`}
            onClick={insertTable}
            aria-label="Insert Table"
            title="Insert Table (type /table)"
          >
            <TableIcon size={15} />
          </button>
          <button
            type="button"
            className={`editor-icon-btn ${editor?.isActive("codeBlock") ? "is-active" : ""}`}
            onClick={toggleCodeBlock}
            aria-label="Code Block"
            title="Code Block (Cmd+Alt+C or ```)"
          >
            <CodeBlockIcon size={15} />
          </button>
          <span className="editor-bar-meta" aria-live="polite">
            {wordCount.toLocaleString()} {wordCount === 1 ? "word" : "words"}
          </span>
        </div>
      </div>

      {editor && (
        <BubbleMenu
          editor={editor}
          options={{ placement: "top", offset: 8 }}
          shouldShow={({ editor: instance, state }) => {
            if (!instance.isEditable) return false;
            if (state.selection.empty) return false;
            if (instance.isActive("codeBlock")) return false;
            if (slashStateRef.current.open) return false;
            return true;
          }}
        >
          <div className="editor-bubble-menu" role="toolbar" aria-label="Text formatting">
            <button
              type="button"
              className={`bubble-icon-btn ${editor.isActive("bold") ? "is-active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleBold().run()}
              aria-label="Bold"
              title="Bold (Cmd+B)"
            >
              <BoldIcon size={14} />
            </button>
            <button
              type="button"
              className={`bubble-icon-btn ${editor.isActive("italic") ? "is-active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleItalic().run()}
              aria-label="Italic"
              title="Italic (Cmd+I)"
            >
              <ItalicIcon size={14} />
            </button>
            <button
              type="button"
              className={`bubble-icon-btn ${editor.isActive("strike") ? "is-active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleStrike().run()}
              aria-label="Strikethrough"
              title="Strikethrough (Cmd+Shift+S)"
            >
              <StrikeIcon size={14} />
            </button>
            <button
              type="button"
              className={`bubble-icon-btn ${editor.isActive("code") ? "is-active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleCode().run()}
              aria-label="Inline Code"
              title="Inline Code (`text`)"
            >
              <InlineCodeIcon size={14} />
            </button>
            <span className="bubble-sep" aria-hidden="true" />
            <button
              type="button"
              className={`bubble-icon-btn ${editor.isActive("heading", { level: 2 }) ? "is-active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
              aria-label="Heading 2"
              title="Heading 2 (Cmd+Alt+2)"
            >
              <Heading2Icon size={14} />
            </button>
            <button
              type="button"
              className={`bubble-icon-btn ${editor.isActive("blockquote") ? "is-active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => editor.chain().focus().toggleBlockquote().run()}
              aria-label="Quote"
              title="Quote (Cmd+Shift+B)"
            >
              <QuoteIcon size={14} />
            </button>
          </div>
        </BubbleMenu>
      )}

      {slashState.open && (
        <div
          className="slash-menu"
          role="listbox"
          aria-label="Insert block"
          style={{ left: `${slashState.left}px`, top: `${slashState.top}px` }}
        >
          {filteredCommands.length > 0 ? (
            filteredCommands.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === activeClampedIndex}
                className={`slash-menu-item ${idx === activeClampedIndex ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() =>
                  updateSlash({ ...slashStateRef.current, activeIndex: idx })
                }
                onClick={() => executeSlashItem(item)}
              >
                <span className="slash-menu-icon">{item.icon}</span>
                <span className="slash-menu-copy">
                  <span className="slash-menu-label">{item.label}</span>
                  <span className="slash-menu-desc">{item.description}</span>
                </span>
              </button>
            ))
          ) : (
            <div className="slash-menu-empty">No matching blocks</div>
          )}
        </div>
      )}

      {!embedded && showDiff && (
        <RewriteDiff
          original={savedText}
          modified={draftText}
          title="Unsaved Document Changes"
          originalLabel="Saved"
          modifiedLabel="Draft"
          acceptLabel="Keep Draft"
          revertLabel="Revert Changes"
          onAccept={() => setShowDiff(false)}
          onRevert={handleRevert}
        />
      )}

      <div className="tiptap-scroll">
        <div className={`doc-prose tiptap-canvas ${saveMode === "docx" ? "docx-page docx-editor-page" : ""}`}>
          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  );
});

export default TiptapEditor;
