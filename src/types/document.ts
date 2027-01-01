export type DocKind =
  | "json"
  | "markdown"
  | "csv"
  | "tsv"
  | "spreadsheet"
  | "docx"
  | "pdf"
  | "pptx"
  | "image"
  | "zip";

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
  hasHeader: boolean;
  frozenRows: number;
}

export interface PptxRun {
  text: string;
  bold: boolean;
  italic: boolean;
  fontSizePt: number | null;
  color: string | null;
  bulletLevel: number | null;
  align: string | null;
}

export interface PptxParagraph {
  runs: PptxRun[];
  bulletLevel: number | null;
  align: string | null;
}

export interface PptxTextBox {
  id: string;
  xPct: number | null;
  yPct: number | null;
  wPct: number | null;
  hPct: number | null;
  isTitle: boolean;
  paragraphs: PptxParagraph[];
}

export interface PptxTable {
  rows: string[][];
  xPct: number | null;
  yPct: number | null;
  wPct: number | null;
  hPct: number | null;
}

export interface PptxImage {
  dataUri: string;
  xPct: number | null;
  yPct: number | null;
  wPct: number | null;
  hPct: number | null;
  alt: string | null;
}

export interface PptxSlide {
  index: number;
  sourcePath: string;
  title: string;
  backgroundColor: string | null;
  textBoxes: PptxTextBox[];
  tables: PptxTable[];
  images: PptxImage[];
  notes: string;
}

export interface PptxSlideEdit {
  sourceIndex: number | null;
  title: string;
  bodyParagraphs: string[];
  notes: string;
  backgroundColor: string | null;
}

export interface CellEdit {
  sheetIndex: number;
  row: number;
  col: number;
  value: string;
}

export interface SaveResponse {
  savedPath: string;
  backupPath: string | null;
  bytesWritten: number;
}

export interface SampleFileInfo {
  name: string;
  path: string;
  kind: DocKind;
  sizeBytes: number;
}

export interface FileChangedPayload {
  doc_id: string;
  path: string;
}

export interface GlobalSearchHit {
  docId?: string | null;
  path: string;
  fileName: string;
  kind: string;
  snippet: string;
  location: string;
  matchCount: number;
}

export interface FolderSearchResponse {
  hits: GlobalSearchHit[];
  scannedFiles: number;
  truncated: boolean;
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
  | { kind: "json"; raw: string; count: number; invalid?: boolean }
  | {
      kind: "markdown";
      html: string;
      rawMarkdown: string;
      headings: HeadingItem[];
    }
  | {
      kind: "docx";
      html: string;
      headings: HeadingItem[];
    }
  | {
      kind: "tabular";
      sheets: SheetInfo[];
    }
  | {
      kind: "pdf";
      streamUrl: string;
      sizeBytes: number;
    }
  | {
      kind: "pptx";
      slides: PptxSlide[];
      aspectRatio: number;
    }
  | {
      kind: "image";
      streamUrl: string;
      mimeType: string;
      width: number | null;
      height: number | null;
      formatLabel: string;
    }
  | {
      kind: "zip";
      archive: ZipArchiveInfo;
    };

export interface ZipEntryInfo {
  name: string;
  path: string;
  compressedSize: number;
  uncompressedSize: number;
  isDir: boolean;
  extension: string;
}

export interface ZipArchiveInfo {
  path: string;
  fileName: string;
  totalEntries: number;
  totalCompressedSize: number;
  totalUncompressedSize: number;
  entries: ZipEntryInfo[];
}

export interface ZipExportResult {
  destPath: string;
  fileCount: number;
  bytesWritten: number;
  skipped: string[];
}

export interface FileInfo {
  path: string;
  fileName: string;
  parentDir: string;
  extension: string;
  sizeBytes: number;
  createdMs: number | null;
  modifiedMs: number | null;
  isReadonly: boolean;
  encoding: string;
  kind: string | null;
}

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

export interface EditorSaveHandle {
  save: (saveAsPath?: string) => Promise<SaveResponse | null>;
}

export interface SearchMatchState {
  currentMatch: number;
  totalMatches: number;
}

export interface SearchNavigationHandle {
  nextMatch: () => void;
  prevMatch: () => void;
}

export interface TabularViewerHandle extends EditorSaveHandle, SearchNavigationHandle {
  jumpToRow: (rowNum1Based: number) => void;
  getTotalRows: () => number;
}

export interface PptxViewerHandle extends EditorSaveHandle, SearchNavigationHandle {
  nextSlide: () => void;
  prevSlide: () => void;
  readSlideTexts: () => string[];
  jumpToSlide: (slideNum1Based: number) => void;
  reorderSlide: (fromIndex: number, toIndex: number) => void;
  getSlideCount: () => number;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  toggleThumbs: () => void;
}

export interface ImageViewerHandle extends EditorSaveHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  toggleFitActual: () => void;
}

export interface PdfViewerHandle extends EditorSaveHandle, SearchNavigationHandle {
  readPageTexts: (signal: AbortSignal) => Promise<string[]>;
  cite: (page: number, snippet: string) => void;
  jumpToPage: (pageNum1Based: number) => void;
  reorderPage: (fromPage1Based: number, toPage1Based: number) => Promise<void>;
  getPageCount: () => number;
  getPageNum: () => number;
  getBytes: () => Promise<Uint8Array>;
  addAnnotation: (ann: import("../lib/annotations").FolioAnnotation) => void;
  removeAnnotation: (id: string) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  toggleThumbs: () => void;
  scrollPage: (direction: 1 | -1) => void;
}

export interface ExtractedTable {
  pageHint: number | null;
  headers: string[];
  rows: string[][];
}

export interface PdfInspectionReport {
  metadata: { fileName: string; sizeBytes: number };
  blocks: Record<"heading" | "paragraph" | "table" | "list" | "code" | "image", number>;
  pages: Array<{ number: number; snippet: string; needsOcr: boolean }>;
  classification: "TextBased" | "Scanned" | "ImageBased" | "Mixed";
  confidence: number;
  pageCount: number;
  textPages: number;
  scannedPages: number;
  pagesNeedingOcr: number[];
  markdown: string;
  tables: ExtractedTable[];
  elapsedMs: number;
}
