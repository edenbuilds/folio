export type EditorBlockType =
  | "paragraph"
  | "heading1"
  | "heading2"
  | "heading3"
  | "blockquote"
  | "codeBlock"
  | "bulletList"
  | "orderedList"
  | "taskList";

export type EditorTextAlign = "left" | "center" | "right" | "justify";

export interface EditorHeadingItem {
  level: number;
  text: string;
  pos: number;
}

export interface EditorImageAttrs {
  src: string;
  alt: string;
  width: string;
}

export interface EditorInspectorState {
  active: boolean;
  blockType: EditorBlockType;
  headingLevel: number | null;
  textAlign: EditorTextAlign;
  marks: {
    bold: boolean;
    italic: boolean;
    underline: boolean;
    strike: boolean;
    code: boolean;
    highlight: boolean;
    subscript: boolean;
    superscript: boolean;
    link: boolean;
  };
  textColor: string | null;
  highlightColor: string | null;
  inTable: boolean;
  isImage: boolean;
  imageAttrs: EditorImageAttrs | null;
  headings: EditorHeadingItem[];
  wordCount: number;
  charCount: number;
  readingTimeMinutes: number;
}

export interface EditorInspectorActions {
  setBlockType: (type: EditorBlockType) => void;
  setTextAlign: (align: EditorTextAlign) => void;
  setTextColor: (color: string | null) => void;
  setHighlightColor: (color: string | null) => void;
  jumpToHeading: (pos: number) => void;
  tableAction: (
    action:
      | "addRowBefore"
      | "addRowAfter"
      | "deleteRow"
      | "addColumnBefore"
      | "addColumnAfter"
      | "deleteColumn"
      | "toggleHeaderRow"
      | "deleteTable"
  ) => void;
  updateImage: (attrs: Partial<{ alt: string; width: string }>) => void;
}
