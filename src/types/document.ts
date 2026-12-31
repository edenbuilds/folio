export type DocKind = "markdown" | "csv" | "tsv" | "spreadsheet" | "docx" | "pdf";

export interface HeadingItem {
  level: number;
  text: string;
  id: string;
}

export interface SheetInfo {
  index: number;
  name: string;
  rowCount: number;
  colCount: number;
  hidden: boolean;
}

export interface DocumentMetadata {
  docId: string;
  fileName: string;
  sizeBytes: number;
  kind: DocKind;
  sheets: SheetInfo[];
  headings: HeadingItem[];
  hasMedia: boolean;
}

export type InitialContent =
  | { kind: "markdown"; html: string; headings: HeadingItem[] }
  | { kind: "docx"; html: string; headings: HeadingItem[] }
  | { kind: "tabular"; sheets: SheetInfo[] }
  | { kind: "pdf"; streamUrl: string; sizeBytes: number };

export interface OpenDocumentResponse {
  metadata: DocumentMetadata;
  initial: InitialContent;
}

export interface SheetPage {
  sheetIndex: number;
  offset: number;
  totalRows: number;
  matchedRows: number;
  colCount: number;
  headers: string[];
  rows: string[][];
}
