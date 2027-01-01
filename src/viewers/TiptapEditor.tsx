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
import StarterKit from "@tiptap/starter-kit";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import Image from "@tiptap/extension-image";
import { CharacterCount, Placeholder } from "@tiptap/extensions";
import Typography from "@tiptap/extension-typography";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { TextStyle } from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import { NodeSelection } from "@tiptap/pm/state";
import { RewriteDiff } from "../components/FolioMotionKit";
import {
  AlignCenterIcon,
  AlignJustifyIcon,
  AlignLeftIcon,
  AlignRightIcon,
  BaselineIcon,
  BoldIcon,
  CodeBlockIcon,
  CopyIcon,
  DividerIcon,
  GripDotsIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  HighlightIcon,
  ImageIcon,
  InlineCodeIcon,
  ItalicIcon,
  LinkIcon,
  ListBulletIcon,
  ListOrderedIcon,
  MoreHorizontalIcon,
  QuoteIcon,
  RedoIcon,
  SquareCheckIcon,
  StrikeIcon,
  SubscriptIcon,
  SuperscriptIcon,
  TableIcon,
  TrashIcon,
  TypeIcon,
  UnderlineIcon,
  UndoIcon,
} from "../components/Icons";
import type {
  EditorBlockType,
  EditorHeadingItem,
  EditorInspectorActions,
  EditorInspectorState,
  EditorTextAlign,
} from "../lib/editorInspector";
import { saveDocx } from "../lib/ipc";
import { lazyLowlight, loadCodeBlockLanguages } from "../lib/lowlightLazy";
import { cleanPastedHtml } from "../lib/smartPaste";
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
  onInspectorChange?: (
    state: EditorInspectorState | null,
    actions: EditorInspectorActions | null
  ) => void;
}

interface SlashCommandItem {
  id: string;
  label: string;
  description: string;
  keywords: string[];
  icon: ReactNode;
  run: (editor: Editor, range: { from: number; to: number }, requestImage?: () => void) => void;
}

interface SlashMenuState {
  open: boolean;
  query: string;
  range: { from: number; to: number };
  left: number;
  top: number;
  activeIndex: number;
}

interface HoveredBlock {
  pos: number;
  size: number;
  top: number;
  left: number;
  height: number;
}

interface BlockDragState {
  fromPos: number;
  fromSize: number;
  targetIndex: number;
  indicatorTop: number;
  indicatorLeft: number;
  indicatorWidth: number;
}

const HIGHLIGHT_SWATCHES = [
  { label: "Acid Lime", value: "#D2FC59" },
  { label: "Lavender", value: "#DAD9FB" },
  { label: "Cobalt Tint", value: "#DCE5FF" },
  { label: "Warm Sand", value: "#FDE68A" },
  { label: "Soft Rose", value: "#FECDD3" },
] as const;

const TEXT_COLOR_SWATCHES = [
  { label: "Ink", value: "#17161B" },
  { label: "Cobalt", value: "#3760F9" },
  { label: "Muted", value: "#52515E" },
  { label: "Crimson", value: "#991B1B" },
  { label: "Forest", value: "#166534" },
] as const;

const ResizableImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (el) => el.getAttribute("width") || el.style.width || null,
        renderHTML: (attrs) =>
          attrs.width ? { style: `width: ${attrs.width}; max-width: 100%; height: auto;` } : {},
      },
    };
  },
});

const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: "h1",
    label: "Heading 1",
    description: "Large section title",
    keywords: ["h1", "heading", "title"],
    icon: <Heading1Icon />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHeading({ level: 1 }).run();
    },
  },
  {
    id: "h2",
    label: "Heading 2",
    description: "Medium section heading",
    keywords: ["h2", "heading", "subtitle"],
    icon: <Heading2Icon />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHeading({ level: 2 }).run();
    },
  },
  {
    id: "h3",
    label: "Heading 3",
    description: "Small subsection heading",
    keywords: ["h3", "heading", "sub"],
    icon: <Heading3Icon />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHeading({ level: 3 }).run();
    },
  },
  {
    id: "bullet",
    label: "Bullet List",
    description: "Unordered list item",
    keywords: ["ul", "bullet", "list"],
    icon: <ListBulletIcon />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleBulletList().run();
    },
  },
  {
    id: "ordered",
    label: "Ordered List",
    description: "Numbered list item",
    keywords: ["ol", "ordered", "number", "list"],
    icon: <ListOrderedIcon />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleOrderedList().run();
    },
  },
  {
    id: "task",
    label: "Task List",
    description: "Interactive checklist items",
    keywords: ["todo", "task", "check", "checkbox", "list"],
    icon: <SquareCheckIcon />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleTaskList().run();
    },
  },
  {
    id: "table",
    label: "Table",
    description: "3 x 3 editable table",
    keywords: ["table", "grid", "rows", "columns"],
    icon: <TableIcon />,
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
    id: "code",
    label: "Code Block",
    description: "Syntax-highlighted snippet",
    keywords: ["code", "pre", "fence", "snippet"],
    icon: <CodeBlockIcon />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleCodeBlock().run();
    },
  },
  {
    id: "quote",
    label: "Blockquote",
    description: "Quoted callout block",
    keywords: ["blockquote", "quote", "cite"],
    icon: <QuoteIcon />,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleBlockquote().run();
    },
  },
  {
    id: "image",
    label: "Image",
    description: "Insert from URL or file",
    keywords: ["image", "img", "photo", "picture"],
    icon: <ImageIcon />,
    run: (editor, range, requestImage) => {
      editor.chain().focus().deleteRange(range).run();
      requestImage?.();
    },
  },
  {
    id: "divider",
    label: "Divider",
    description: "Horizontal rule",
    keywords: ["hr", "divider", "rule", "line"],
    icon: <DividerIcon />,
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

function findSlashMatch(editor: Editor): { query: string; from: number; to: number } | null {
  const { selection } = editor.state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if ($from.parent.type.name === "codeBlock") return null;

  const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "\0");
  const match = textBefore.match(/(?:^|\s)\/([^\s/]*)$/);
  if (!match) return null;

  const query = match[1];
  const from = $from.pos - query.length - 1;
  const to = $from.pos;
  return { query, from, to };
}

function detectBlockType(editor: Editor): { blockType: EditorBlockType; headingLevel: number | null } {
  if (editor.isActive("heading", { level: 1 })) return { blockType: "heading1", headingLevel: 1 };
  if (editor.isActive("heading", { level: 2 })) return { blockType: "heading2", headingLevel: 2 };
  if (editor.isActive("heading", { level: 3 })) return { blockType: "heading3", headingLevel: 3 };
  if (editor.isActive("taskList")) return { blockType: "taskList", headingLevel: null };
  if (editor.isActive("bulletList")) return { blockType: "bulletList", headingLevel: null };
  if (editor.isActive("orderedList")) return { blockType: "orderedList", headingLevel: null };
  if (editor.isActive("blockquote")) return { blockType: "blockquote", headingLevel: null };
  if (editor.isActive("codeBlock")) return { blockType: "codeBlock", headingLevel: null };
  return { blockType: "paragraph", headingLevel: null };
}

function detectTextAlign(editor: Editor): EditorTextAlign {
  if (editor.isActive({ textAlign: "center" })) return "center";
  if (editor.isActive({ textAlign: "right" })) return "right";
  if (editor.isActive({ textAlign: "justify" })) return "justify";
  return "left";
}

function buildInspectorState(editor: Editor): EditorInspectorState {
  const { blockType, headingLevel } = detectBlockType(editor);
  const headings: EditorHeadingItem[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "heading") {
      const level = Number(node.attrs.level ?? 1);
      const text = node.textContent.trim();
      if (text) headings.push({ level, text, pos });
    }
  });

  const cc = editor.storage.characterCount as
    | { words?: () => number; characters?: () => number }
    | undefined;
  const rawText = editor.getText();
  const wordCount =
    cc?.words?.() ?? (rawText.trim() ? rawText.trim().split(/\s+/).length : 0);
  const charCount = cc?.characters?.() ?? rawText.length;
  const readingTimeMinutes = wordCount === 0 ? 0 : Math.max(1, Math.round(wordCount / 200));

  const isImage = editor.isActive("image");
  const imgAttrs = isImage ? editor.getAttributes("image") : null;
  const textStyleAttrs = editor.getAttributes("textStyle");
  const highlightAttrs = editor.getAttributes("highlight");

  return {
    active: true,
    blockType,
    headingLevel,
    textAlign: detectTextAlign(editor),
    marks: {
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      underline: editor.isActive("underline"),
      strike: editor.isActive("strike"),
      code: editor.isActive("code"),
      highlight: editor.isActive("highlight"),
      subscript: editor.isActive("subscript"),
      superscript: editor.isActive("superscript"),
      link: editor.isActive("link"),
    },
    textColor: typeof textStyleAttrs?.color === "string" ? textStyleAttrs.color : null,
    highlightColor: typeof highlightAttrs?.color === "string" ? highlightAttrs.color : null,
    inTable: editor.isActive("table"),
    isImage,
    imageAttrs: isImage
      ? {
          src: String(imgAttrs?.src ?? ""),
          alt: String(imgAttrs?.alt ?? ""),
          width: String(imgAttrs?.width ?? ""),
        }
      : null,
    headings,
    wordCount,
    charCount,
    readingTimeMinutes,
  };
}

function getTopLevelBlocks(editor: Editor): Array<{ pos: number; size: number; index: number }> {
  const blocks: Array<{ pos: number; size: number; index: number }> = [];
  let index = 0;
  editor.state.doc.forEach((node, offset) => {
    blocks.push({ pos: offset, size: node.nodeSize, index });
    index += 1;
  });
  return blocks;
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
    onInspectorChange,
  },
  ref
) {
  const shellRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const slashStateRef = useRef<SlashMenuState>(INITIAL_SLASH_STATE);
  const filteredCommandsRef = useRef<SlashCommandItem[]>(SLASH_COMMANDS);
  const editorRef = useRef<Editor | null>(null);
  const onInspectorChangeRef = useRef(onInspectorChange);
  onInspectorChangeRef.current = onInspectorChange;

  const [slashState, setSlashState] = useState<SlashMenuState>(INITIAL_SLASH_STATE);
  const [wordCount, setWordCount] = useState(0);
  const [charCount, setCharCount] = useState(0);
  const [isDirty, setIsDirty] = useState(false);
  const [showDiff, setShowDiff] = useState(false);
  const [savedHtml, setSavedHtml] = useState(initialHtml);
  const [savedText, setSavedText] = useState("");
  const [draftText, setDraftText] = useState("");
  const [, setSelectionTick] = useState(0);

  // Popover state inside Bubble Menu & Toolbar overflow
  const [bubbleSubmenu, setBubbleSubmenu] = useState<"none" | "highlight" | "color" | "link" | "align">("none");
  const [toolbarMoreOpen, setToolbarMoreOpen] = useState(false);
  const toolbarMoreRef = useRef<HTMLDivElement>(null);
  const [linkDraft, setLinkDraft] = useState("");

  // Block drag handle state
  const [hoveredBlock, setHoveredBlock] = useState<HoveredBlock | null>(null);
  const [blockMenuOpen, setBlockMenuOpen] = useState(false);
  const [blockDrag, setBlockDrag] = useState<BlockDragState | null>(null);
  const blockDragRef = useRef<BlockDragState | null>(null);
  blockDragRef.current = blockDrag;

  // Image prompt modal (lightweight inline bar)
  const [imagePromptOpen, setImagePromptOpen] = useState(false);
  const [imageUrlDraft, setImageUrlDraft] = useState("");

  const requestImageInsert = useCallback(() => {
    setImageUrlDraft("");
    setImagePromptOpen(true);
  }, []);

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
      item.run(instance, current.range, requestImageInsert);
    },
    [closeSlash, requestImageInsert]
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
      const menuWidth = 244;
      const rawLeft = coords.left - rect.left;
      const left = Math.max(12, Math.min(rawLeft, rect.width - menuWidth - 12));
      const top = Math.max(44, coords.bottom - rect.top + 8);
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

  const applyBlockType = useCallback((instance: Editor, type: EditorBlockType) => {
    const chain = instance.chain().focus();
    switch (type) {
      case "paragraph":
        chain.setParagraph().run();
        break;
      case "heading1":
        chain.setHeading({ level: 1 }).run();
        break;
      case "heading2":
        chain.setHeading({ level: 2 }).run();
        break;
      case "heading3":
        chain.setHeading({ level: 3 }).run();
        break;
      case "blockquote":
        chain.toggleBlockquote().run();
        break;
      case "codeBlock":
        chain.toggleCodeBlock().run();
        break;
      case "bulletList":
        chain.toggleBulletList().run();
        break;
      case "orderedList":
        chain.toggleOrderedList().run();
        break;
      case "taskList":
        chain.toggleTaskList().run();
        break;
    }
  }, []);

  const buildActions = useCallback(
    (instance: Editor): EditorInspectorActions => ({
      setBlockType: (type) => applyBlockType(instance, type),
      setTextAlign: (align) => {
        instance.chain().focus().setTextAlign(align).run();
      },
      setTextColor: (color) => {
        if (!color) instance.chain().focus().unsetColor().run();
        else instance.chain().focus().setColor(color).run();
      },
      setHighlightColor: (color) => {
        if (!color) instance.chain().focus().unsetHighlight().run();
        else instance.chain().focus().setHighlight({ color }).run();
      },
      jumpToHeading: (pos) => {
        if (instance.isDestroyed) return;
        const clamped = Math.max(0, Math.min(pos + 1, instance.state.doc.content.size));
        instance.chain().focus().setTextSelection(clamped).run();
        const dom = instance.view.nodeDOM(pos);
        if (dom instanceof HTMLElement) {
          dom.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      },
      tableAction: (action) => {
        const chain = instance.chain().focus();
        switch (action) {
          case "addRowBefore":
            chain.addRowBefore().run();
            break;
          case "addRowAfter":
            chain.addRowAfter().run();
            break;
          case "deleteRow":
            chain.deleteRow().run();
            break;
          case "addColumnBefore":
            chain.addColumnBefore().run();
            break;
          case "addColumnAfter":
            chain.addColumnAfter().run();
            break;
          case "deleteColumn":
            chain.deleteColumn().run();
            break;
          case "toggleHeaderRow":
            chain.toggleHeaderRow().run();
            break;
          case "deleteTable":
            chain.deleteTable().run();
            break;
        }
      },
      updateImage: (attrs) => {
        if (!instance.isActive("image")) return;
        instance.chain().focus().updateAttributes("image", attrs).run();
      },
    }),
    [applyBlockType]
  );

  const emitInspector = useCallback(
    (instance: Editor) => {
      const state = buildInspectorState(instance);
      setWordCount(state.wordCount);
      setCharCount(state.charCount);
      onInspectorChangeRef.current?.(state, buildActions(instance));
    },
    [buildActions]
  );

  const editor = useEditor({
    extensions: [
      // StarterKit v3 already includes Link and Underline; disable codeBlock in favor of CodeBlockLowlight.
      StarterKit.configure({
        codeBlock: false,
        link: {
          openOnClick: false,
          autolink: true,
        },
      }),
      CodeBlockLowlight.configure({
        lowlight: lazyLowlight,
      }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      TaskList,
      TaskItem.configure({ nested: true }),
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      ResizableImage.configure({ inline: false, allowBase64: true }),
      Placeholder.configure({
        placeholder: "Write something, or type / for blocks...",
      }),
      Typography,
      CharacterCount,
      Subscript,
      Superscript,
      TextStyle,
      Color,
    ],
    content: initialHtml,
    editorProps: {
      attributes: {
        "data-doc-select-root": "true",
      },
      transformPastedHTML: (html) => cleanPastedHtml(html),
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
      loadCodeBlockLanguages(instance);
      emitInspector(instance);
    },
    onUpdate: ({ editor: instance, transaction }) => {
      if (transaction.getMeta("lowlightRefresh")) return;
      const text = instance.getText();
      setDraftText(text);
      setIsDirty(true);
      onDirtyChange?.(true);
      onHtmlChange?.(instance.getHTML());
      loadCodeBlockLanguages(instance);
      emitInspector(instance);
      syncSlashFromEditor(instance);
    },
    onSelectionUpdate: ({ editor: instance }) => {
      setSelectionTick((t) => t + 1);
      setBubbleSubmenu("none");
      emitInspector(instance);
      syncSlashFromEditor(instance);
    },
    onTransaction: ({ editor: instance }) => {
      setSelectionTick((t) => t + 1);
      loadCodeBlockLanguages(instance);
    },
  });

  useEffect(() => {
    editorRef.current = editor ?? null;
    if (editor) {
      emitInspector(editor);
    }
    return () => {
      onInspectorChangeRef.current?.(null, null);
    };
  }, [editor, emitInspector]);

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

  useEffect(() => {
    if (!blockMenuOpen) return;
    const onPointerDown = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest(".block-action-menu") || target?.closest(".block-drag-handle")) return;
      setBlockMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [blockMenuOpen]);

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

  const handleRevert = () => {
    if (!editor) return;
    editor.commands.setContent(savedHtml, { emitUpdate: false });
    const text = editor.getText();
    setDraftText(text);
    emitInspector(editor);
    setIsDirty(false);
    setShowDiff(false);
    onDirtyChange?.(false);
  };

  // --- Custom MIT-only Block Drag Handle ---
  const findTopLevelBlockAtY = useCallback((clientY: number): HoveredBlock | null => {
    const instance = editorRef.current;
    const canvas = canvasRef.current;
    if (!instance || !canvas || instance.isDestroyed) return null;
    const pm = canvas.querySelector(".ProseMirror");
    if (!pm) return null;
    const canvasRect = canvas.getBoundingClientRect();
    const children = Array.from(pm.children) as HTMLElement[];
    if (children.length === 0) return null;

    let bestEl: HTMLElement | null = null;
    let bestIndex = -1;
    for (let i = 0; i < children.length; i++) {
      const rect = children[i].getBoundingClientRect();
      if (clientY >= rect.top - 4 && clientY <= rect.bottom + 4) {
        bestEl = children[i];
        bestIndex = i;
        break;
      }
    }
    if (!bestEl || bestIndex < 0) return null;
    const blocks = getTopLevelBlocks(instance);
    const meta = blocks[bestIndex];
    if (!meta) return null;

    const elRect = bestEl.getBoundingClientRect();
    return {
      pos: meta.pos,
      size: meta.size,
      top: elRect.top - canvasRect.top,
      left: elRect.left - canvasRect.left - 28,
      height: elRect.height,
    };
  }, []);

  const handleCanvasMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (blockMenuOpen || blockDragRef.current) return;
      const hit = findTopLevelBlockAtY(e.clientY);
      setHoveredBlock((prev) => {
        if (!hit && !prev) return null;
        if (hit && prev && hit.pos === prev.pos && Math.abs(hit.top - prev.top) < 1) {
          return prev;
        }
        return hit;
      });
    },
    [blockMenuOpen, findTopLevelBlockAtY]
  );

  const handleCanvasMouseLeave = useCallback(() => {
    if (blockMenuOpen || blockDragRef.current) return;
    setHoveredBlock(null);
  }, [blockMenuOpen]);

  const computeDropTarget = useCallback((clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const pm = canvas.querySelector(".ProseMirror");
    if (!pm) return null;
    const canvasRect = canvas.getBoundingClientRect();
    const pmRect = pm.getBoundingClientRect();
    const children = Array.from(pm.children) as HTMLElement[];
    if (children.length === 0) return null;

    let targetIndex = children.length;
    let indicatorTop = children[children.length - 1].getBoundingClientRect().bottom - canvasRect.top;

    for (let i = 0; i < children.length; i++) {
      const rect = children[i].getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        targetIndex = i;
        indicatorTop = rect.top - canvasRect.top - 2;
        break;
      }
    }

    return {
      targetIndex,
      indicatorTop,
      indicatorLeft: pmRect.left - canvasRect.left,
      indicatorWidth: pmRect.width,
    };
  }, []);

  const handleGripPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!hoveredBlock || !editor) return;
    const startY = e.clientY;
    const startX = e.clientX;
    const origin = hoveredBlock;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) {
        return;
      }
      moved = true;
      setBlockMenuOpen(false);
      const drop = computeDropTarget(ev.clientY);
      if (drop) {
        setBlockDrag({
          fromPos: origin.pos,
          fromSize: origin.size,
          ...drop,
        });
      }
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);

      const activeDrag = blockDragRef.current;
      setBlockDrag(null);
      if (!moved) {
        setBlockMenuOpen((v) => !v);
        return;
      }
      if (!activeDrag || editor.isDestroyed) return;

      const blocks = getTopLevelBlocks(editor);
      const fromIdx = blocks.findIndex((b) => b.pos === activeDrag.fromPos);
      if (fromIdx < 0) return;
      let insertIdx = activeDrag.targetIndex;
      if (insertIdx === fromIdx || insertIdx === fromIdx + 1) return;

      const doc = editor.state.doc;
      const movedNode = doc.nodeAt(activeDrag.fromPos);
      if (!movedNode) return;

      const insertPos =
        insertIdx >= blocks.length ? doc.content.size : blocks[insertIdx].pos;
      const tr = editor.state.tr;
      const fromStart = activeDrag.fromPos;
      const fromEnd = fromStart + activeDrag.fromSize;

      if (insertPos > fromEnd) {
        tr.insert(insertPos, movedNode);
        tr.delete(fromStart, fromEnd);
      } else {
        tr.delete(fromStart, fromEnd);
        tr.insert(insertPos, movedNode);
      }
      editor.view.dispatch(tr.scrollIntoView());
      setHoveredBlock(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const selectHoveredBlock = () => {
    if (!editor || !hoveredBlock) return;
    const node = editor.state.doc.nodeAt(hoveredBlock.pos);
    if (!node) return;
    if (node.isTextblock) {
      editor.chain().focus().setTextSelection(hoveredBlock.pos + 1).run();
    } else {
      const tr = editor.state.tr.setSelection(
        NodeSelection.create(editor.state.doc, hoveredBlock.pos)
      );
      editor.view.dispatch(tr);
      editor.commands.focus();
    }
  };

  const duplicateHoveredBlock = () => {
    if (!editor || !hoveredBlock) return;
    const node = editor.state.doc.nodeAt(hoveredBlock.pos);
    if (!node) return;
    const end = hoveredBlock.pos + hoveredBlock.size;
    editor.view.dispatch(editor.state.tr.insert(end, node.copy(node.content)));
    setBlockMenuOpen(false);
  };

  const deleteHoveredBlock = () => {
    if (!editor || !hoveredBlock) return;
    const end = hoveredBlock.pos + hoveredBlock.size;
    editor.view.dispatch(editor.state.tr.delete(hoveredBlock.pos, end));
    setBlockMenuOpen(false);
    setHoveredBlock(null);
  };

  const turnHoveredBlockInto = (type: EditorBlockType) => {
    if (!editor || !hoveredBlock) return;
    selectHoveredBlock();
    applyBlockType(editor, type);
    setBlockMenuOpen(false);
  };

  const applyLink = () => {
    if (!editor) return;
    const trimmed = linkDraft.trim();
    if (!trimmed) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
    } else {
      const href = /^(https?:\/\/|mailto:|#|\/)/i.test(trimmed)
        ? trimmed
        : `https://${trimmed}`;
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    }
    setBubbleSubmenu("none");
  };

  const insertImageByUrl = () => {
    if (!editor) return;
    const src = imageUrlDraft.trim();
    if (src) {
      editor.chain().focus().setImage({ src }).run();
    }
    setImagePromptOpen(false);
    setImageUrlDraft("");
  };

  const handleImageFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !editor) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        editor.chain().focus().setImage({ src: reader.result, alt: file.name }).run();
        setImagePromptOpen(false);
      }
    };
    reader.readAsDataURL(file);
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
          <button
            type="button"
            className="editor-icon-btn"
            onClick={() => editor?.chain().focus().undo().run()}
            disabled={!editor?.can().undo()}
            aria-label="Undo"
            title="Undo (Cmd+Z)"
          >
            <UndoIcon />
          </button>
          <button
            type="button"
            className="editor-icon-btn"
            onClick={() => editor?.chain().focus().redo().run()}
            disabled={!editor?.can().redo()}
            aria-label="Redo"
            title="Redo (Cmd+Shift+Z)"
          >
            <RedoIcon />
          </button>
          <button
            type="button"
            className={`editor-icon-btn ${editor?.isActive("bold") ? "is-active" : ""}`}
            onClick={() => editor?.chain().focus().toggleBold().run()}
            aria-label="Bold"
            title="Bold (Cmd+B)"
          >
            <BoldIcon />
          </button>
          <div className="viewer-more-wrap" ref={toolbarMoreRef}>
            <button
              type="button"
              className={`editor-icon-btn ${toolbarMoreOpen ? "is-active" : ""}`}
              aria-haspopup="menu"
              aria-expanded={toolbarMoreOpen}
              aria-label="More formatting and insert options"
              title="More formatting & insert options (/)"
              onClick={() => setToolbarMoreOpen((v) => !v)}
            >
              <MoreHorizontalIcon />
            </button>
            {toolbarMoreOpen && (
              <div className="viewer-more-menu" role="menu" aria-label="Formatting and insert actions">
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  onClick={() => {
                    editor?.chain().focus().toggleItalic().run();
                    setToolbarMoreOpen(false);
                  }}
                >
                  <ItalicIcon />
                  <span>Italic</span>
                  <kbd className="popover-kbd">Cmd+I</kbd>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  onClick={() => {
                    editor?.chain().focus().toggleBulletList().run();
                    setToolbarMoreOpen(false);
                  }}
                >
                  <ListBulletIcon />
                  <span>Bullet List</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  onClick={() => {
                    editor?.chain().focus().toggleTaskList().run();
                    setToolbarMoreOpen(false);
                  }}
                >
                  <SquareCheckIcon />
                  <span>Task List</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  onClick={() => {
                    editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
                    setToolbarMoreOpen(false);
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
                    editor?.chain().focus().toggleCodeBlock().run();
                    setToolbarMoreOpen(false);
                  }}
                >
                  <CodeBlockIcon />
                  <span>Code Block</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  onClick={() => {
                    setToolbarMoreOpen(false);
                    requestImageInsert();
                  }}
                >
                  <ImageIcon />
                  <span>Insert Image</span>
                </button>
                {!embedded && isDirty && (
                  <>
                    <div className="popover-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className={`popover-item ${showDiff ? "is-active" : ""}`}
                      onClick={() => {
                        setShowDiff((v) => !v);
                        setToolbarMoreOpen(false);
                      }}
                    >
                      <span>{showDiff ? "Hide Diff" : "View Unsaved Diff"}</span>
                    </button>
                  </>
                )}
                <div className="popover-sep" role="separator" />
                <div className="viewer-more-menu-label">
                  {wordCount.toLocaleString()} words / {charCount.toLocaleString()} chars
                </div>
              </div>
            )}
          </div>
          {extraRightControl}
        </div>
      </div>

      {imagePromptOpen && (
        <div className="editor-inline-prompt" role="dialog" aria-label="Insert image">
          <input
            type="url"
            className="editor-inline-input"
            placeholder="Paste image URL (https://...) or choose a local file"
            value={imageUrlDraft}
            autoFocus
            onChange={(e) => setImageUrlDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                insertImageByUrl();
              } else if (e.key === "Escape") {
                setImagePromptOpen(false);
              }
            }}
          />
          <button
            type="button"
            className="mac-btn primary tool-btn-sm"
            onClick={insertImageByUrl}
            disabled={!imageUrlDraft.trim()}
          >
            Insert
          </button>
          <button
            type="button"
            className="mac-btn tool-btn-sm"
            onClick={() => imageInputRef.current?.click()}
          >
            File...
          </button>
          <button
            type="button"
            className="mac-btn tool-btn-sm"
            onClick={() => setImagePromptOpen(false)}
          >
            Cancel
          </button>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={handleImageFilePicked}
          />
        </div>
      )}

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
          <div className="editor-bubble-wrap">
            <div className="editor-bubble-menu" role="toolbar" aria-label="Text formatting">
              <button
                type="button"
                className={`bubble-icon-btn ${editor.isActive("bold") ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => editor.chain().focus().toggleBold().run()}
                aria-label="Bold"
                title="Bold (Cmd+B)"
              >
                <BoldIcon />
              </button>
              <button
                type="button"
                className={`bubble-icon-btn ${editor.isActive("italic") ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => editor.chain().focus().toggleItalic().run()}
                aria-label="Italic"
                title="Italic (Cmd+I)"
              >
                <ItalicIcon />
              </button>
              <button
                type="button"
                className={`bubble-icon-btn ${editor.isActive("underline") ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => editor.chain().focus().toggleUnderline().run()}
                aria-label="Underline"
                title="Underline (Cmd+U)"
              >
                <UnderlineIcon />
              </button>
              <button
                type="button"
                className={`bubble-icon-btn ${editor.isActive("strike") ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => editor.chain().focus().toggleStrike().run()}
                aria-label="Strikethrough"
                title="Strikethrough (Cmd+Shift+S)"
              >
                <StrikeIcon />
              </button>
              <button
                type="button"
                className={`bubble-icon-btn ${editor.isActive("highlight") || bubbleSubmenu === "highlight" ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  setBubbleSubmenu((m) => (m === "highlight" ? "none" : "highlight"))
                }
                aria-label="Highlight"
                title="Highlight color"
              >
                <HighlightIcon />
              </button>
              <button
                type="button"
                className={`bubble-icon-btn ${bubbleSubmenu === "color" ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  setBubbleSubmenu((m) => (m === "color" ? "none" : "color"))
                }
                aria-label="Text Color"
                title="Text color"
              >
                <BaselineIcon />
              </button>
              <button
                type="button"
                className={`bubble-icon-btn ${editor.isActive("code") ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => editor.chain().focus().toggleCode().run()}
                aria-label="Inline Code"
                title="Inline Code (`text`)"
              >
                <InlineCodeIcon />
              </button>
              <button
                type="button"
                className={`bubble-icon-btn ${editor.isActive("subscript") ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => editor.chain().focus().toggleSubscript().run()}
                aria-label="Subscript"
                title="Subscript"
              >
                <SubscriptIcon />
              </button>
              <button
                type="button"
                className={`bubble-icon-btn ${editor.isActive("superscript") ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => editor.chain().focus().toggleSuperscript().run()}
                aria-label="Superscript"
                title="Superscript"
              >
                <SuperscriptIcon />
              </button>
              <span className="bubble-sep" aria-hidden="true" />
              <button
                type="button"
                className={`bubble-icon-btn ${bubbleSubmenu === "align" ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  setBubbleSubmenu((m) => (m === "align" ? "none" : "align"))
                }
                aria-label="Alignment"
                title="Text alignment"
              >
                <AlignLeftIcon />
              </button>
              <button
                type="button"
                className={`bubble-icon-btn ${editor.isActive("link") || bubbleSubmenu === "link" ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const currentHref = String(editor.getAttributes("link")?.href ?? "");
                  setLinkDraft(currentHref);
                  setBubbleSubmenu((m) => (m === "link" ? "none" : "link"));
                }}
                aria-label="Link"
                title="Add or edit link"
              >
                <LinkIcon />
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
                <Heading2Icon />
              </button>
              <button
                type="button"
                className={`bubble-icon-btn ${editor.isActive("blockquote") ? "is-active" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => editor.chain().focus().toggleBlockquote().run()}
                aria-label="Quote"
                title="Quote (Cmd+Shift+B)"
              >
                <QuoteIcon />
              </button>
            </div>

            {bubbleSubmenu === "highlight" && (
              <div className="bubble-submenu" role="group" aria-label="Highlight colors">
                {HIGHLIGHT_SWATCHES.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    className="color-dot"
                    style={{ backgroundColor: s.value }}
                    title={s.label}
                    aria-label={s.label}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      editor.chain().focus().toggleHighlight({ color: s.value }).run();
                      setBubbleSubmenu("none");
                    }}
                  />
                ))}
                <button
                  type="button"
                  className="bubble-clear-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    editor.chain().focus().unsetHighlight().run();
                    setBubbleSubmenu("none");
                  }}
                >
                  Clear
                </button>
              </div>
            )}

            {bubbleSubmenu === "color" && (
              <div className="bubble-submenu" role="group" aria-label="Text colors">
                {TEXT_COLOR_SWATCHES.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    className="color-dot"
                    style={{ backgroundColor: s.value }}
                    title={s.label}
                    aria-label={s.label}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      editor.chain().focus().setColor(s.value).run();
                      setBubbleSubmenu("none");
                    }}
                  />
                ))}
                <button
                  type="button"
                  className="bubble-clear-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    editor.chain().focus().unsetColor().run();
                    setBubbleSubmenu("none");
                  }}
                >
                  Reset
                </button>
              </div>
            )}

            {bubbleSubmenu === "align" && (
              <div className="bubble-submenu" role="group" aria-label="Text alignment">
                {(
                  [
                    { id: "left", label: "Left", icon: <AlignLeftIcon /> },
                    { id: "center", label: "Center", icon: <AlignCenterIcon /> },
                    { id: "right", label: "Right", icon: <AlignRightIcon /> },
                    { id: "justify", label: "Justify", icon: <AlignJustifyIcon /> },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`bubble-icon-btn ${editor.isActive({ textAlign: item.id }) ? "is-active" : ""}`}
                    title={item.label}
                    aria-label={`Align ${item.label}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      editor.chain().focus().setTextAlign(item.id).run();
                      setBubbleSubmenu("none");
                    }}
                  >
                    {item.icon}
                  </button>
                ))}
              </div>
            )}

            {bubbleSubmenu === "link" && (
              <div className="bubble-submenu bubble-link-form">
                <input
                  type="url"
                  className="editor-inline-input"
                  placeholder="https://example.com"
                  value={linkDraft}
                  autoFocus
                  onChange={(e) => setLinkDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      applyLink();
                    } else if (e.key === "Escape") {
                      setBubbleSubmenu("none");
                    }
                  }}
                />
                <button
                  type="button"
                  className="bubble-clear-btn is-primary"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={applyLink}
                >
                  Apply
                </button>
              </div>
            )}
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

      <div ref={scrollRef} className="tiptap-scroll">
        <div
          ref={canvasRef}
          className={`doc-prose tiptap-canvas ${saveMode === "docx" ? "docx-page docx-editor-page" : ""}`}
          onMouseMove={handleCanvasMouseMove}
          onMouseLeave={handleCanvasMouseLeave}
        >
          {hoveredBlock && (
            <button
              type="button"
              className={`block-drag-handle ${blockMenuOpen ? "is-open" : ""}`}
              style={{
                top: `${Math.max(0, hoveredBlock.top + 2)}px`,
                left: `${Math.max(4, hoveredBlock.left)}px`,
              }}
              aria-label="Drag to reorder or click for block actions"
              title="Drag to reorder, click for block actions"
              onPointerDown={handleGripPointerDown}
            >
              <GripDotsIcon />
            </button>
          )}

          {hoveredBlock && blockMenuOpen && (
            <div
              className="block-action-menu"
              role="menu"
              aria-label="Block actions"
              style={{
                top: `${Math.max(0, hoveredBlock.top + 28)}px`,
                left: `${Math.max(4, hoveredBlock.left)}px`,
              }}
            >
              <div className="block-menu-label">Turn into</div>
              <button type="button" role="menuitem" onClick={() => turnHoveredBlockInto("paragraph")}>
                <TypeIcon />
                <span>Text</span>
              </button>
              <button type="button" role="menuitem" onClick={() => turnHoveredBlockInto("heading1")}>
                <Heading1Icon />
                <span>Heading 1</span>
              </button>
              <button type="button" role="menuitem" onClick={() => turnHoveredBlockInto("heading2")}>
                <Heading2Icon />
                <span>Heading 2</span>
              </button>
              <button type="button" role="menuitem" onClick={() => turnHoveredBlockInto("heading3")}>
                <Heading3Icon />
                <span>Heading 3</span>
              </button>
              <button type="button" role="menuitem" onClick={() => turnHoveredBlockInto("bulletList")}>
                <ListBulletIcon />
                <span>Bullet List</span>
              </button>
              <button type="button" role="menuitem" onClick={() => turnHoveredBlockInto("orderedList")}>
                <ListOrderedIcon />
                <span>Ordered List</span>
              </button>
              <button type="button" role="menuitem" onClick={() => turnHoveredBlockInto("taskList")}>
                <SquareCheckIcon />
                <span>Task List</span>
              </button>
              <button type="button" role="menuitem" onClick={() => turnHoveredBlockInto("blockquote")}>
                <QuoteIcon />
                <span>Blockquote</span>
              </button>
              <button type="button" role="menuitem" onClick={() => turnHoveredBlockInto("codeBlock")}>
                <CodeBlockIcon />
                <span>Code Block</span>
              </button>
              <div className="popover-sep" role="separator" />
              <button type="button" role="menuitem" onClick={duplicateHoveredBlock}>
                <CopyIcon />
                <span>Duplicate</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="is-danger"
                onClick={deleteHoveredBlock}
              >
                <TrashIcon />
                <span>Delete</span>
              </button>
            </div>
          )}

          {blockDrag && (
            <div
              className="block-drop-indicator"
              aria-hidden="true"
              style={{
                top: `${blockDrag.indicatorTop}px`,
                left: `${blockDrag.indicatorLeft}px`,
                width: `${blockDrag.indicatorWidth}px`,
              }}
            />
          )}

          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  );
});

export default TiptapEditor;
