import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { headingSelector, proseRoot, readChatSource } from "./lib/chatSources";
import type { DocCitation } from "./lib/docIndex";
import type { JsonHandle } from "./viewers/JsonViewer";
import type { AboutModalTab } from "./components/AboutModal";
import { CommandPalette, type PaletteItem, type PaletteMode } from "./components/CommandPalette";
import { ConfirmCloseModal } from "./components/ConfirmCloseModal";
import type {
  ConnectAiGroupScope,
  ConnectAiScopeMode,
} from "./components/ConnectAiModal";
import { FileHoverCard, type HoverCardPayload } from "./components/FileHoverCard";
import {
  RightInspector,
  loadInspectorPrefs,
  saveInspectorPrefs,
  type InspectorMode,
  type InspectorTabId,
} from "./components/RightInspector";
import type {
  EditorInspectorActions,
  EditorInspectorState,
} from "./lib/editorInspector";
import {
  AnimatedList,
  Folder,
  FolderFloat,
  PinCluster,
  type PinClusterItem,
} from "./components/FolioMotionKit";
import { PageAiActions } from "./components/PageAiActions";
import { SelectionActionBar, type SelectionSnapshot } from "./components/SelectionActionBar";
import {
  ANNOTATION_TYPE_LABELS,
  ANNOTATION_TYPES,
  addAnnotation as appendAnnotation,
  createAnnotationId,
  filterAnnotations,
  formatAnnotationsMarkdown,
  loadSidecarAnnotations,
  parseAnnotationsJson,
  removeAnnotation as filterOutAnnotation,
  saveSidecarAnnotations,
  serializeAnnotationsJson,
  type AnnotationType,
  type FolioAnnotation,
} from "./lib/annotations";
import {
  AlertIcon,
  ArrowRightIcon,
  CanvasGridIcon,
  ChatIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CloseIcon,
  CommandIcon,
  EditIcon,
  ExportIcon,
  FileEmptyIcon,
  FileKindIcon,
  FileTextIcon,
  FilterIcon,
  FocusModeIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  FolioMark,
  GripDotsIcon,
  HomeTabIcon,
  InfoIcon,
  InspectorRightIcon,
  KeyboardIcon,
  MoreHorizontalIcon,
  PinIcon,
  PlugIcon,
  PlusIcon,
  PrinterIcon,
  SearchIcon,
  SettingsIcon,
  SidebarIcon,
  SignatureIcon,
  SplitViewIcon,
  ThemeModeIcon,
  TOOLBAR_ICON_SIZE,
  ToolsIcon,
  TrashIcon,
  ZoomInIcon,
  ZoomOutIcon,
  ZoomResetIcon,
} from "./components/Icons";
import { JumpPopover } from "./components/JumpPopover";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { ShortcutsModal } from "./components/ShortcutsModal";
import { SplitSidebar } from "./components/SplitSidebar";
import { DOCUMENT_TOOLS, type ToolId } from "./lib/documentToolsMeta";
import type {
  CanvasCardItem,
  WorkspaceCanvasHandle,
} from "./components/WorkspaceCanvas";
import {
  buildInlineStyledHtml,
  buildPptxStandaloneHtml,
  copyStyledHtml,
} from "./lib/exportHtml";
import {
  describeOpenError,
  fileBadgeFromDocKind,
  fileBadgeFromPath,
  formatBytes,
  formatError,
  uint8ToBase64,
  type FriendlyError,
} from "./lib/format";
import {
  closeDocument,
  drainPendingOpens,
  exportHtml,
  getSamplesDir,
  listSampleFiles,
  openDocument,
  promptSaveAs,
  usesNativeVibrancy,
  writeBinaryFile,
} from "./lib/ipc";
import { reorderTabs, shortcutAction, TAB_DRAG_MIME } from "./lib/navigation";
import { performScopedSelectAll } from "./lib/selectAll";
import {
  DEFAULT_RESPONSIVE_STATE,
  loadResponsiveMap,
  resolveTargetWidth,
  saveResponsiveMap,
  tabResponsiveStorageKey,
  toggleResponsiveOrientation,
  type ResponsivePreset,
  type ResponsivePreviewState,
} from "./lib/responsivePreview";
import {
  ResponsivePreviewControl,
  ResponsivePreviewShell,
} from "./components/ResponsivePreviewMenu";
import {
  addFileTag,
  addFileToGroup,
  createGroup,
  deleteGroup,
  FORMAT_FILTER_CHIPS,
  getFileTags,
  getPrimaryGroupForFile,
  isFilePinned,
  loadWorkspaceGroups,
  matchesFormatFilter,
  moveFileBetweenGroups,
  removeFileFromGroup,
  removeFileTag,
  renameGroup,
  saveWorkspaceGroups,
  sortWithPinnedFirst,
  toggleGroupExpanded,
  togglePinFile,
  type FormatFilterChip,
  type WorkspaceGroupsState,
} from "./lib/workspaceGroups";
import {
  applyThemeSettings,
  cycleThemeMode,
  getSystemPrefersDark,
  loadThemeSettings,
  saveThemeSettings,
  themeModeLabel,
  type UserThemeSettings,
} from "./themes/presets";
import type {
  DocKind,
  EditorSaveHandle,
  FileChangedPayload,
  GlobalSearchHit,
  ImageViewerHandle,
  OpenDocumentResponse,
  PdfViewerHandle,
  PptxViewerHandle,
  SampleFileInfo,
  SaveResponse,
  SearchMatchState,
  SearchNavigationHandle,
  TabularViewerHandle,
} from "./types/document";
import { RichHtmlViewer } from "./viewers/RichHtmlViewer";

// Lazy-loaded heavy viewers, editors, modals, and drawers to keep initial JS lean.
const PdfViewer = lazy(() =>
  import("./viewers/PdfViewer").then((m) => ({ default: m.PdfViewer }))
);
const PptxViewer = lazy(() =>
  import("./viewers/PptxViewer").then((m) => ({ default: m.PptxViewer }))
);
const TabularViewer = lazy(() =>
  import("./viewers/TabularViewer").then((m) => ({ default: m.TabularViewer }))
);
const OfficeKitXlsxViewer = lazy(() =>
  import("./viewers/OfficeKitXlsxViewer").then((m) => ({ default: m.OfficeKitXlsxViewer }))
);
const JsonViewer = lazy(() =>
  import("./viewers/JsonViewer").then((m) => ({ default: m.JsonViewer }))
);
const ZipViewer = lazy(() =>
  import("./viewers/ZipViewer").then((m) => ({ default: m.ZipViewer }))
);
const ImageViewer = lazy(() =>
  import("./viewers/ImageViewer").then((m) => ({ default: m.ImageViewer }))
);
const MarkdownEditor = lazy(() =>
  import("./viewers/MarkdownEditor").then((m) => ({ default: m.MarkdownEditor }))
);
const TiptapEditor = lazy(() => import("./viewers/TiptapEditor"));
const PdfESignModal = lazy(() =>
  import("./components/PdfESignModal").then((m) => ({ default: m.PdfESignModal }))
);
const ConnectAiModal = lazy(() =>
  import("./components/ConnectAiModal").then((m) => ({ default: m.ConnectAiModal }))
);
const WorkspaceCanvas = lazy(() =>
  import("./components/WorkspaceCanvas").then((m) => ({ default: m.WorkspaceCanvas }))
);
const ToolsDrawer = lazy(() =>
  import("./components/ToolsDrawer").then((m) => ({ default: m.ToolsDrawer }))
);
const ExportModal = lazy(() =>
  import("./components/ExportModal").then((m) => ({ default: m.ExportModal }))
);
const GlobalSearchModal = lazy(() =>
  import("./components/GlobalSearchModal").then((m) => ({ default: m.GlobalSearchModal }))
);
const AboutModal = lazy(() =>
  import("./components/AboutModal").then((m) => ({ default: m.AboutModal }))
);

function ViewerFallback({ label = "Loading..." }: { label?: string }) {
  return (
    <section className="state-stage">
      <div className="doc-loading-card">
        <div className="loading-header">
          <div className="spinner-ring" aria-hidden="true" />
          <div className="loading-copy">
            <strong>{label}</strong>
          </div>
        </div>
      </div>
    </section>
  );
}

function LazyPanel({ open, children }: { open: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  if (!mounted) return null;
  return <Suspense fallback={null}>{children}</Suspense>;
}

const RECENT_FILES_KEY = "folio.recentFiles";
const RECENT_FILES_META_KEY = "folio.recentFilesMeta.v1";
const MAX_RECENT_FILES = 8;

type RecentSortKey = "date" | "name" | "type" | "size";

interface RecentFileMeta {
  openedAt?: number;
  sizeBytes?: number;
  kind?: DocKind;
}

const SUPPORTED_EXTENSIONS = [
  "md",
  "mdx",
  "markdown",
  "json",
  "geojson",
  "csv",
  "tsv",
  "xls",
  "xlsx",
  "xlsm",
  "ods",
  "docx",
  "pdf",
  "pptx",
  "zip",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "svg",
  "bmp",
  "tiff",
  "tif",
  "avif",
  "ico",
] as const;

const FORMAT_CHIPS = [
  { badge: "MD" as const, label: "MD" },
  { badge: "DOCX" as const, label: "DOCX" },
  { badge: "PDF" as const, label: "PDF" },
  { badge: "XLSX" as const, label: "XLSX" },
  { badge: "CSV" as const, label: "CSV" },
  { badge: "PPTX" as const, label: "PPTX" },
  { badge: "JSON" as const, label: "JSON" },
  { badge: "ZIP" as const, label: "ZIP" },
  { badge: "IMG" as const, label: "Images" },
] as const;

interface PdfMeta {
  pageNum: number;
  pageCount: number;
  scale: number;
}

interface PptxMeta {
  slideIndex: number;
  slideCount: number;
  titles: string[];
  zoom: number;
}

interface ImageMeta {
  width: number;
  height: number;
  zoomPercent: number;
  zoomMode: "fit" | "actual" | "custom";
}

interface FolioTab {
  id: string;
  path: string | null;
  doc: OpenDocumentResponse | null;
  loading: boolean;
  loadingPath: string | null;
  error: FriendlyError | null;
  errorPath: string | null;
  activeSheetIndex: number;
  sheetOrder?: number[];
  editMode: boolean;
  isDirty: boolean;
  editVersion: number;
  saveStatus: "idle" | "unsaved" | "saving" | "saved" | "error";
  diskChanged: boolean;
  searchQuery: string;
  matchState: SearchMatchState;
  zoomPercent: number;
  scrolled: boolean;
  pdfMeta?: PdfMeta;
  pptxMeta?: PptxMeta;
  imageMeta?: ImageMeta;
}

type FileDropZone = "none" | "tabs" | "left" | "right" | "split-edge" | "canvas" | "default";
type TabWorkspaceDropZone = "none" | "left" | "right" | "split";

function buildCardExcerpt(tab: FolioTab): string[] {
  const doc = tab.doc;
  if (!doc) return [];
  if (doc.initial.kind === "json") return doc.initial.raw.slice(0, 500).split(/\r?\n/).slice(0, 5);
  if (doc.initial.kind === "markdown") {
    const rawLines = doc.initial.rawMarkdown
      .split(/\r?\n/)
      .map((line) => line.replace(/^#+\s*/, "").replace(/^[>*\-]\s+/, "").replace(/[`*_~]/g, "").trim())
      .filter((line) => line.length > 0 && !/^[-|:\s]+$/.test(line));
    return rawLines.slice(0, 5);
  }
  if (doc.initial.kind === "docx") {
    const textLines = stripHtmlTags(doc.initial.html)
      .split(/\n+/)
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    if (textLines.length >= 2) return textLines.slice(0, 5);
    const headings = doc.metadata.headings.map((h) => h.text).filter(Boolean);
    if (headings.length > 0) return headings.slice(0, 5);
    return textLines.slice(0, 5);
  }
  if (doc.initial.kind === "tabular") {
    return doc.initial.sheets.slice(0, 4).map((s) =>
      `${s.name}: ${s.rowCount.toLocaleString()} rows x ${s.colCount} cols`
    );
  }
  if (doc.initial.kind === "pptx") {
    return doc.initial.slides
      .slice(0, 5)
      .map((s, i) => `${i + 1}. ${s.title.trim() || `Slide ${i + 1}`}`);
  }
  if (doc.initial.kind === "pdf") {
    const count = tab.pdfMeta?.pageCount ?? 0;
    const lines = [doc.metadata.fileName];
    if (count > 0) lines.push(`${count} ${count === 1 ? "page" : "pages"}`);
    lines.push("Portable Document Format");
    return lines;
  }
  if (doc.initial.kind === "zip") {
    const files = doc.initial.archive.entries.filter((e) => !e.isDir);
    return [
      `${files.length} ${files.length === 1 ? "file" : "files"} in archive`,
      ...files.slice(0, 4).map((e) => e.path),
    ];
  }
  return [];
}

const AUTOSAVE_DELAY_MS = 900;

let tabCounter = 1;
function createWelcomeTab(): FolioTab {
  return {
    id: `tab-${tabCounter++}`,
    path: null,
    doc: null,
    loading: false,
    loadingPath: null,
    error: null,
    errorPath: null,
    activeSheetIndex: 0,
    editMode: false,
    isDirty: false,
    editVersion: 0,
    saveStatus: "idle",
    diskChanged: false,
    searchQuery: "",
    matchState: { currentMatch: 0, totalMatches: 0 },
    zoomPercent: 100,
    scrolled: false,
  };
}

function saveDialogConfig(kind: DocKind, currentPath: string | null): {
  filterName: string;
  extensions: string[];
  defaultPath?: string;
} {
  const defaultPath = currentPath ?? undefined;
  switch (kind) {
    case "json":
      return { filterName: "JSON", extensions: ["json", "geojson"], defaultPath };
    case "markdown":
      return { filterName: "Markdown", extensions: ["md", "mdx", "markdown"], defaultPath };
    case "docx":
      return { filterName: "Word Document", extensions: ["docx"], defaultPath };
    case "pdf":
      return { filterName: "PDF Document", extensions: ["pdf"], defaultPath };
    case "csv":
      return { filterName: "CSV", extensions: ["csv"], defaultPath };
    case "tsv":
      return { filterName: "TSV", extensions: ["tsv"], defaultPath };
    case "spreadsheet":
      return { filterName: "Excel Workbook", extensions: ["xlsx"], defaultPath };
    case "pptx":
      return { filterName: "PowerPoint", extensions: ["pptx"], defaultPath };
    case "image":
      return { filterName: "Image", extensions: ["png", "jpg", "jpeg", "webp"], defaultPath };
    case "zip":
      return { filterName: "ZIP Archive", extensions: ["zip"], defaultPath };
  }
}

function isSupportedFile(filePath: string): boolean {
  const dot = filePath.lastIndexOf(".");
  if (dot < 0) return false;
  const ext = filePath.slice(dot + 1).toLowerCase();
  return (SUPPORTED_EXTENSIONS as readonly string[]).includes(ext);
}

function loadRecentFiles(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_FILES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item === "string" && item.trim() && !seen.has(item)) {
        seen.add(item);
        out.push(item);
        if (out.length >= MAX_RECENT_FILES) break;
      }
    }
    return out;
  } catch {
    return [];
  }
}

function saveRecentFiles(paths: string[]): void {
  try {
    localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(paths));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

function loadRecentFilesMeta(): Record<string, RecentFileMeta> {
  try {
    const raw = localStorage.getItem(RECENT_FILES_META_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, RecentFileMeta>;
  } catch {
    return {};
  }
}

function saveRecentFilesMeta(meta: Record<string, RecentFileMeta>): void {
  try {
    localStorage.setItem(RECENT_FILES_META_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

function splitDisplayPath(fullPath: string): { name: string; dir: string } {
  const sepIdx = Math.max(fullPath.lastIndexOf("/"), fullPath.lastIndexOf("\\"));
  const name = sepIdx >= 0 ? fullPath.slice(sepIdx + 1) : fullPath;
  let dir = sepIdx > 0 ? fullPath.slice(0, sepIdx) : sepIdx === 0 ? "/" : "";
  dir = dir.replace(/^\/Users\/[^/]+/, "~").replace(/^\/home\/[^/]+/, "~");
  return { name, dir };
}

function parentDirPath(fullPath: string | null): string | null {
  if (!fullPath) return null;
  const sepIdx = Math.max(fullPath.lastIndexOf("/"), fullPath.lastIndexOf("\\"));
  if (sepIdx < 0) return null;
  if (sepIdx === 0) return "/";
  return fullPath.slice(0, sepIdx);
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ");
}

function formatReadingTime(words: number): string {
  if (words === 0) return "0 min read";
  const mins = Math.max(1, Math.round(words / 200));
  return words < 100 ? "< 1 min read" : `${mins} min read`;
}

function computeDocStats(tab: FolioTab): string[] {
  const doc = tab.doc;
  if (!doc) return [];
  const items: string[] = [];
  if (doc.initial.kind === "markdown") {
    const words = countWords(doc.initial.rawMarkdown);
    items.push(`${words.toLocaleString()} ${words === 1 ? "word" : "words"}`);
    items.push(formatReadingTime(words));
  } else if (doc.initial.kind === "docx") {
    const words = countWords(stripHtmlTags(doc.initial.html));
    items.push(`${words.toLocaleString()} ${words === 1 ? "word" : "words"}`);
    items.push(formatReadingTime(words));
  } else if (doc.initial.kind === "tabular") {
    const sheetCount = doc.initial.sheets.length;
    items.push(`${sheetCount} ${sheetCount === 1 ? "sheet" : "sheets"}`);
    const activeSheet =
      doc.initial.sheets.find((s) => s.index === tab.activeSheetIndex) ??
      doc.initial.sheets[0];
    if (activeSheet) {
      const r = activeSheet.rowCount;
      items.push(`${r.toLocaleString()} ${r === 1 ? "row" : "rows"}`);
    }
  } else if (doc.initial.kind === "pptx") {
    const slideCount = tab.pptxMeta?.slideCount ?? doc.initial.slides.length;
    items.push(`${slideCount} ${slideCount === 1 ? "slide" : "slides"}`);
  } else if (doc.initial.kind === "pdf") {
    if (tab.pdfMeta && tab.pdfMeta.pageCount > 0) {
      items.push(`Page ${tab.pdfMeta.pageNum} / ${tab.pdfMeta.pageCount}`);
    }
  } else if (doc.initial.kind === "image") {
    const w = tab.imageMeta?.width || doc.initial.width || 0;
    const h = tab.imageMeta?.height || doc.initial.height || 0;
    if (w > 0 && h > 0) {
      items.push(`${w.toLocaleString()} x ${h.toLocaleString()} px`);
    }
  }
  if (doc.initial.kind === "json") items.push(doc.initial.count + (doc.initial.count === 1 ? " entry" : " entries"));
  if (doc.initial.kind === "zip") {
    const fileCount = doc.initial.archive.entries.filter((e) => !e.isDir).length;
    items.push(`${fileCount} ${fileCount === 1 ? "file" : "files"}`);
  }
  items.push(formatBytes(doc.metadata.sizeBytes));
  return items;
}

function shortBackupLabel(backupPath: string): string {
  const idx = backupPath.indexOf(".folio-backups");
  if (idx >= 0) return backupPath.slice(idx);
  const { name } = splitDisplayPath(backupPath);
  return `.folio-backups/${name}`;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLSelectElement) return true;
  if (target.isContentEditable) return true;
  if (target.closest(".ProseMirror")) return true;
  return false;
}

/**
 * Selects a balanced representative set of sample files containing at least one
 * file from every available format (MD, DOCX, PDF, XLSX/CSV/TSV, PPTX, Image).
 */
function pickFeaturedSamples(items: SampleFileInfo[]): SampleFileInfo[] {
  if (items.length <= 6) return items;
  const groupMatchers: Array<(s: SampleFileInfo) => boolean> = [
    (s) => s.kind === "markdown",
    (s) => s.kind === "docx",
    (s) => s.kind === "pdf",
    (s) => s.kind === "spreadsheet" || s.kind === "csv" || s.kind === "tsv",
    (s) => s.kind === "pptx",
    (s) => s.kind === "image",
  ];
  const preferred: SampleFileInfo[] = [];
  const used = new Set<string>();
  const rank = (s: SampleFileInfo) => {
    const n = s.name.toLowerCase();
    if (n.includes("showcase") || n.includes("demo") || n.includes("sample") || n.includes("multisheet")) return 0;
    if (n.includes("readme") || n.includes("arxiv") || n.includes("brand")) return 1;
    return 2;
  };
  for (const match of groupMatchers) {
    const candidates = items.filter((s) => match(s) && !used.has(s.path));
    if (candidates.length === 0) continue;
    candidates.sort((a, b) => rank(a) - rank(b) || a.sizeBytes - b.sizeBytes);
    preferred.push(candidates[0]);
    used.add(candidates[0].path);
  }
  // Add up to 2 extra useful samples (e.g. a CSV alongside XLSX or a Mermaid MD).
  const extraOrder = [
    (s: SampleFileInfo) => s.kind === "csv",
    (s: SampleFileInfo) => s.name.toLowerCase().includes("mermaid"),
    (s: SampleFileInfo) => s.kind === "markdown",
    (s: SampleFileInfo) => s.kind === "pdf",
  ];
  for (const match of extraOrder) {
    if (preferred.length >= 8) break;
    const found = items.find((s) => match(s) && !used.has(s.path));
    if (found) {
      preferred.push(found);
      used.add(found.path);
    }
  }
  return preferred;
}

function tabDisplayTitle(tab: FolioTab): string {
  if (tab.doc) return tab.doc.metadata.fileName;
  if (tab.loading && tab.loadingPath) return splitDisplayPath(tab.loadingPath).name;
  if (tab.error && tab.errorPath) return splitDisplayPath(tab.errorPath).name;
  if (tab.path) return splitDisplayPath(tab.path).name;
  return "Welcome";
}

function tabBadgeKind(tab: FolioTab) {
  if (tab.doc) return fileBadgeFromDocKind(tab.doc.metadata.kind, tab.doc.metadata.fileName);
  if (tab.loading && tab.loadingPath) return fileBadgeFromPath(tab.loadingPath);
  if (tab.error && tab.errorPath) return fileBadgeFromPath(tab.errorPath);
  return fileBadgeFromPath(tab.path);
}

function buildDocMetaSubtitle(tab: FolioTab): string | null {
  const doc = tab.doc;
  if (!doc) return null;
  const parts: string[] = [];
  if (doc.initial.kind === "pdf" && tab.pdfMeta && tab.pdfMeta.pageCount > 0) {
    parts.push(`${tab.pdfMeta.pageCount} ${tab.pdfMeta.pageCount === 1 ? "page" : "pages"}`);
  } else if (doc.initial.kind === "pptx" && tab.pptxMeta && tab.pptxMeta.slideCount > 0) {
    parts.push(`${tab.pptxMeta.slideCount} ${tab.pptxMeta.slideCount === 1 ? "slide" : "slides"}`);
  } else if (doc.initial.kind === "tabular") {
    if (doc.initial.sheets.length > 1) {
      parts.push(`${doc.initial.sheets.length} sheets`);
    } else if (doc.initial.sheets.length === 1) {
      const r = doc.initial.sheets[0].rowCount;
      parts.push(`${r.toLocaleString()} ${r === 1 ? "row" : "rows"}`);
    }
  } else if (doc.initial.kind === "image") {
    const w = tab.imageMeta?.width || doc.initial.width || 0;
    const h = tab.imageMeta?.height || doc.initial.height || 0;
    if (w > 0 && h > 0) parts.push(`${w}x${h} px`);
  }
  if (doc.initial.kind === "json") parts.push(doc.initial.count + (doc.initial.count === 1 ? " entry" : " entries"));
  parts.push(formatBytes(doc.metadata.sizeBytes));
  return parts.join(" · ");
}

export default function App({ captureMode = false }: { captureMode?: boolean } = {}) {
  const [tabs, renderTabs] = useState<FolioTab[]>(() => [createWelcomeTab()]);
  const [activeTabId, renderActiveTabId] = useState(tabs[0].id);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [recentExpanded, setRecentExpanded] = useState(true);
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inspectorPrefs, setInspectorPrefs] = useState(() => loadInspectorPrefs());
  const [responsiveMap, setResponsiveMap] = useState<Record<string, ResponsivePreviewState>>(() =>
    loadResponsiveMap()
  );
  const updateResponsiveForTab = useCallback(
    (tabId: string, path: string | null, updater: (prev: ResponsivePreviewState) => ResponsivePreviewState) => {
      const key = tabResponsiveStorageKey(tabId, path);
      setResponsiveMap((prev) => {
        const cur = prev[key] ?? DEFAULT_RESPONSIVE_STATE;
        const nextState = updater(cur);
        if (
          nextState.preset === cur.preset &&
          nextState.orientation === cur.orientation &&
          nextState.customWidth === cur.customWidth
        ) {
          return prev;
        }
        const nextMap = { ...prev, [key]: nextState };
        saveResponsiveMap(nextMap);
        return nextMap;
      });
    },
    []
  );
  const [inspectorOverlay, setInspectorOverlay] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 960px)").matches : false
  );
  const [editorInspectorState, setEditorInspectorState] = useState<EditorInspectorState | null>(null);
  const [editorInspectorActions, setEditorInspectorActions] = useState<EditorInspectorActions | null>(null);
  const inspectorMode = inspectorPrefs.mode;
  const inspectorWidth = inspectorPrefs.width;
  const inspectorTab = inspectorPrefs.activeTab;
  const aiOpen = inspectorMode === "expanded" && inspectorTab === "ask";
  const fileInfoOpen = inspectorMode === "expanded" && inspectorTab === "info";
  const setInspectorMode = useCallback((next: InspectorMode) => {
    setInspectorPrefs((prev) => (prev.mode === next ? prev : { ...prev, mode: next }));
  }, []);
  const setInspectorWidth = useCallback((next: number) => {
    setInspectorPrefs((prev) => (prev.width === next ? prev : { ...prev, width: next }));
  }, []);
  const setInspectorTab = useCallback((next: InspectorTabId) => {
    setInspectorPrefs((prev) => (prev.activeTab === next ? prev : { ...prev, activeTab: next }));
  }, []);
  const toggleInspectorPanel = useCallback(() => {
    setInspectorPrefs((prev) => ({
      ...prev,
      mode: prev.mode === "expanded" ? "rail" : "expanded",
    }));
  }, []);
  const setAiOpen = useCallback((value: boolean | ((prev: boolean) => boolean)) => {
    setInspectorPrefs((prev) => {
      const wasOpen = prev.mode === "expanded" && prev.activeTab === "ask";
      const next = typeof value === "function" ? value(wasOpen) : value;
      if (next) return { ...prev, mode: "expanded", activeTab: "ask" };
      if (wasOpen) return { ...prev, mode: "rail" };
      return prev;
    });
  }, []);
  const setFileInfoOpen = useCallback((value: boolean | ((prev: boolean) => boolean)) => {
    setInspectorPrefs((prev) => {
      const wasOpen = prev.mode === "expanded" && prev.activeTab === "info";
      const next = typeof value === "function" ? value(wasOpen) : value;
      if (next) return { ...prev, mode: "expanded", activeTab: "info" };
      if (wasOpen) return { ...prev, mode: "rail" };
      return prev;
    });
  }, []);
  const handleEditorInspectorChange = useCallback(
    (state: EditorInspectorState | null, actions: EditorInspectorActions | null) => {
      setEditorInspectorState(state);
      setEditorInspectorActions(actions);
    },
    []
  );
  const [toolsOpen, setToolsOpen] = useState(false);
  const [toolsInitialId, setToolsInitialId] = useState<ToolId | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportModalMode, setExportModalMode] = useState<"single" | "batch">("single");
  const [exportModalGroupId, setExportModalGroupId] = useState<string | null>(null);
  const [workspaceGroups, setWorkspaceGroups] = useState<WorkspaceGroupsState>(() =>
    loadWorkspaceGroups()
  );
  const [sidebarFormatFilter, setSidebarFormatFilter] = useState<FormatFilterChip>("All");
  const [groupsSectionExpanded, setGroupsSectionExpanded] = useState(true);
  const [openFilesExpanded, setOpenFilesExpanded] = useState(true);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState("");
  const [dragOverGroupId, setDragOverGroupId] = useState<string | null>(null);
  const [aiModelEnabled, setAiModelEnabled] = useState(false);
  const [aiGroupFilter, setAiGroupFilter] = useState<{ name: string; paths: string[] } | null>(null);
  const [hoverCard, setHoverCard] = useState<HoverCardPayload | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [draggedTabId, setDraggedTabId] = useState<string | null>(null);
  const [dropTargetTab, setDropTargetTab] = useState<{ id: string; side: "before" | "after" } | null>(null);
  const [recentFiles, setRecentFiles] = useState<string[]>(() => loadRecentFiles());
  const [recentMeta, setRecentMeta] = useState<Record<string, RecentFileMeta>>(() =>
    loadRecentFilesMeta()
  );
  const [outlineFilter, setOutlineFilter] = useState("");
  const [outlineFilterOpen, setOutlineFilterOpen] = useState(false);
  const [sidebarListFilter, setSidebarListFilter] = useState("");
  const [recentFilter, setRecentFilter] = useState("");
  const [recentSort, setRecentSort] = useState<RecentSortKey>("date");
  const [sampleFiles, setSampleFiles] = useState<SampleFileInfo[]>([]);
  const [showAllSamples, setShowAllSamples] = useState(false);
  const [themeSettings, setThemeSettings] = useState<UserThemeSettings>(() => loadThemeSettings());
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => getSystemPrefersDark());
  const [pendingCloseTabId, setPendingCloseTabId] = useState<string | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [canvasMode, setCanvasMode] = useState(false);
  const [fileDropZone, setFileDropZone] = useState<FileDropZone>("none");
  const [tabWorkspaceDropZone, setTabWorkspaceDropZone] = useState<TabWorkspaceDropZone>("none");
  const [sidebarDragState, setSidebarDragState] = useState<{
    kind: "pdf" | "pptx" | "sheet";
    fromId: number;
    overId: number;
    side: "above" | "below";
  } | null>(null);
  const [splitTabId, setSplitTabId] = useState<string | null>(null);
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [activePane, setActivePane] = useState<"primary" | "secondary">("primary");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteMode, setPaletteMode] = useState<PaletteMode>("commands");
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 859px)").matches : false
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [aboutTab, setAboutTab] = useState<AboutModalTab>("overview");
  const [connectAiOpen, setConnectAiOpen] = useState(false);
  const [connectAiScopeMode, setConnectAiScopeMode] = useState<ConnectAiScopeMode>("all");
  const [connectAiGroupScope, setConnectAiGroupScope] = useState<ConnectAiGroupScope | null>(null);
  const [esignOpen, setEsignOpen] = useState(false);
  const [aiPrefillPrompt, setAiPrefillPrompt] = useState<string | null>(null);
  const [annotationsByTab, setAnnotationsByTab] = useState<Record<string, FolioAnnotation[]>>({});
  const [annotationFilter, setAnnotationFilter] = useState<AnnotationType | "all">("all");
  const [annotationsExpanded, setAnnotationsExpanded] = useState(true);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const annotationImportRef = useRef<HTMLInputElement>(null);
  const tabPanelsRef = useRef<HTMLDivElement>(null);
  const tabStripRef = useRef<HTMLElement>(null);
  const workspaceCanvasRef = useRef<WorkspaceCanvasHandle>(null);
  const sidebarBeforeFocusRef = useRef(true);
  const jsonRefs = useRef<Record<string, JsonHandle | null>>({});
  const editorRefs = useRef<Record<string, EditorSaveHandle | null>>({});
  const tabularRefs = useRef<Record<string, TabularViewerHandle | null>>({});
  const pdfRefs = useRef<Record<string, PdfViewerHandle | null>>({});
  const pptxRefs = useRef<Record<string, PptxViewerHandle | null>>({});
  const imageRefs = useRef<Record<string, ImageViewerHandle | null>>({});
  const richNavRefs = useRef<Record<string, SearchNavigationHandle | null>>({});
  const proseRefs = useRef<Record<string, HTMLElement | null>>({});
  const proseRefObjs = useRef<Record<string, React.RefObject<HTMLElement | null>>>({});
  const dirtyHandlers = useRef<Record<string, (dirty: boolean) => void>>({});
  const matchHandlers = useRef<Record<string, (state: SearchMatchState) => void>>({});
  const pdfMetaHandlers = useRef<Record<string, (meta: PdfMeta) => void>>({});
  const pptxMetaHandlers = useRef<Record<string, (meta: PptxMeta) => void>>({});
  const imageMetaHandlers = useRef<Record<string, (meta: ImageMeta) => void>>({});
  const scrollRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const tabsRef = useRef<FolioTab[]>(tabs);
  const activeTabIdRef = useRef<string>(activeTabId);
  const liveTabIdsRef = useRef(new Set(tabs.map((tab) => tab.id)));
  const closingWindowRef = useRef(false);
  const savingRef = useRef(false);
  const pickingRef = useRef(false);
  const htmlDragDepth = useRef(0);
  const draggingTabIdRef = useRef<string | null>(null);
  const showSearchRef = useRef(false);
  const editScrollPositionsRef = useRef<Record<string, { scrollTop: number; ratio: number }>>({});
  const pendingEditRestoreRef = useRef<string | null>(null);
  const pendingZoomScrollRef = useRef<{ tabId: string; ratio: number } | null>(null);
  const autosaveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const autoSavingTabsRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  const focusModeRef = useRef(focusMode);
  const canvasModeRef = useRef(canvasMode);
  const splitTabIdRef = useRef<string | null>(splitTabId);
  const fileDropZoneRef = useRef<FileDropZone>(fileDropZone);
  const tabWorkspaceDropZoneRef = useRef<TabWorkspaceDropZone>(tabWorkspaceDropZone);
  const paletteOpenRef = useRef(paletteOpen);
  const settingsOpenRef = useRef(settingsOpen);
  const aiOpenRef = useRef(aiOpen);
  const toolsOpenRef = useRef(toolsOpen);
  const jumpOpenRef = useRef(jumpOpen);
  const isCompactViewportRef = useRef(isCompactViewport);

  useEffect(() => {
    showSearchRef.current = showSearch;
  }, [showSearch]);
  useEffect(() => {
    focusModeRef.current = focusMode;
  }, [focusMode]);
  useEffect(() => {
    canvasModeRef.current = canvasMode;
  }, [canvasMode]);
  useEffect(() => {
    splitTabIdRef.current = splitTabId;
  }, [splitTabId]);
  useEffect(() => {
    fileDropZoneRef.current = fileDropZone;
  }, [fileDropZone]);
  useEffect(() => {
    tabWorkspaceDropZoneRef.current = tabWorkspaceDropZone;
  }, [tabWorkspaceDropZone]);
  useEffect(() => {
    paletteOpenRef.current = paletteOpen;
  }, [paletteOpen]);
  useEffect(() => {
    settingsOpenRef.current = settingsOpen;
  }, [settingsOpen]);
  useEffect(() => {
    aiOpenRef.current = aiOpen;
  }, [aiOpen]);
  useEffect(() => {
    toolsOpenRef.current = toolsOpen;
  }, [toolsOpen]);
  useEffect(() => {
    jumpOpenRef.current = jumpOpen;
  }, [jumpOpen]);
  useEffect(() => {
    isCompactViewportRef.current = isCompactViewport;
  }, [isCompactViewport]);

  useEffect(() => {
    saveInspectorPrefs(inspectorPrefs);
  }, [inspectorPrefs]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 960px)");
    const onChange = (e: MediaQueryListEvent) => setInspectorOverlay(e.matches);
    setInspectorOverlay(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Detect macOS native fullscreen so the ~78px traffic-light inset collapses cleanly.
  useEffect(() => {
    let active = true;
    const syncFullscreen = async () => {
      try {
        const fs = await getCurrentWindow().isFullscreen();
        if (active) setIsFullscreen(fs);
      } catch {
        if (active) setIsFullscreen(Boolean(document.fullscreenElement));
      }
    };
    void syncFullscreen();
    let unlistenResize: (() => void) | undefined;
    void getCurrentWindow()
      .onResized(() => {
        void syncFullscreen();
      })
      .then((fn) => {
        if (active) unlistenResize = fn;
        else fn();
      })
      .catch(() => {});
    const onDomFs = () => void syncFullscreen();
    document.addEventListener("fullscreenchange", onDomFs);
    window.addEventListener("resize", onDomFs);
    return () => {
      active = false;
      unlistenResize?.();
      document.removeEventListener("fullscreenchange", onDomFs);
      window.removeEventListener("resize", onDomFs);
    };
  }, []);

  // Dismiss More ("...") toolbar popover on outside click or Escape.
  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!moreMenuRef.current?.contains(e.target as Node)) setMoreMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [moreMenuOpen]);

  // Close About modal on Escape.
  useEffect(() => {
    if (!aboutOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAboutOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [aboutOpen]);

  // Responsive viewport detection: below 860px auto-collapse sidebar into overlay drawer.
  useEffect(() => {
    const mq = window.matchMedia?.("(max-width: 859px)");
    if (!mq) return;
    const sync = (matches: boolean) => {
      setIsCompactViewport(matches);
      if (matches) {
        setSidebarOpen(false);
      }
    };
    sync(mq.matches);
    const onChange = (e: MediaQueryListEvent) => sync(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Finder can deliver a whole batch before the next React commit. Publish
  // reservations, removals and activation synchronously, including Welcome.
  const setTabs = useCallback((change: (prev: FolioTab[]) => FolioTab[]) => {
    const next = change(tabsRef.current);
    tabsRef.current = next;
    liveTabIdsRef.current = new Set(next.map((tab) => tab.id));
    renderTabs(next);
  }, []);

  const setActiveTabId = useCallback((id: string) => {
    if (!liveTabIdsRef.current.has(id)) return;
    activeTabIdRef.current = id;
    renderActiveTabId(id);
  }, []);

  // Ensure activeTabId always points to an existing tab.
  const effectiveActiveTab = useMemo(() => {
    return tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  }, [tabs, activeTabId]);

  const currentTabId = effectiveActiveTab.id;
  const activeDoc = effectiveActiveTab.doc;
  const effectiveSplitTab = useMemo(() => {
    if (!splitTabId || splitTabId === currentTabId) return null;
    return tabs.find((t) => t.id === splitTabId) ?? null;
  }, [splitTabId, currentTabId, tabs]);
  const isSplitActive = Boolean(effectiveSplitTab);

  useLayoutEffect(() => {
    document.querySelector(".doc-tab.is-active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [currentTabId]);

  // Listen to macOS system Light/Dark changes live.
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    setSystemPrefersDark(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    applyThemeSettings(themeSettings, systemPrefersDark);
    saveThemeSettings(themeSettings);
  }, [themeSettings, systemPrefersDark]);

  // Update native window title when switching tabs or loading a document.
  useEffect(() => {
    const title = activeDoc
      ? `${activeDoc.metadata.fileName} - Folio`
      : "Folio";
    void getCurrentWindow()
      .setTitle(title)
      .catch(() => {
        // Ignore outside Tauri.
      });
  }, [activeDoc]);

  useEffect(() => {
    mountedRef.current = true;
    void usesNativeVibrancy()
      .then((enabled) => {
        if (enabled) document.documentElement.classList.add("vibrant");
      })
      .catch(() => {
        // Plain Vite preview outside Tauri.
      });

    const loadSamples = () => {
      void listSampleFiles()
        .then((items) => {
          if (mountedRef.current) setSampleFiles(items);
        })
        .catch(() => {
          // Ignore when running outside Tauri.
        });
    };
    const idleApi = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let cancelDeferred: (() => void) | undefined;
    if (typeof idleApi.requestIdleCallback === "function") {
      const id = idleApi.requestIdleCallback(loadSamples, { timeout: 600 });
      cancelDeferred = () => idleApi.cancelIdleCallback?.(id);
    } else {
      const id = window.setTimeout(loadSamples, 120);
      cancelDeferred = () => window.clearTimeout(id);
    }

    return () => {
      mountedRef.current = false;
      cancelDeferred?.();
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    if (!bannerError) return;
    const id = setTimeout(() => setBannerError(null), 6000);
    return () => clearTimeout(id);
  }, [bannerError]);

  const updateTab = useCallback((tabId: string, updater: (tab: FolioTab) => FolioTab) => {
    const prev = tabsRef.current;
    const index = prev.findIndex((tab) => tab.id === tabId);
    if (index < 0) return;
    const next = updater(prev[index]);
    if (next !== prev[index]) setTabs(() => prev.map((t, i) => i === index ? next : t));
  }, [setTabs]);

  const cleanupTabRefs = useCallback((tabId: string) => {
    delete jsonRefs.current[tabId];
    delete editorRefs.current[tabId];
    delete tabularRefs.current[tabId];
    delete pdfRefs.current[tabId];
    delete pptxRefs.current[tabId];
    delete imageRefs.current[tabId];
    delete richNavRefs.current[tabId];
    delete proseRefs.current[tabId];
    delete proseRefObjs.current[tabId];
    delete dirtyHandlers.current[tabId];
    delete matchHandlers.current[tabId];
    delete pdfMetaHandlers.current[tabId];
    delete pptxMetaHandlers.current[tabId];
    delete imageMetaHandlers.current[tabId];
    delete scrollRefs.current[tabId];
    delete editScrollPositionsRef.current[tabId];
    const timer = autosaveTimersRef.current[tabId];
    if (timer) {
      clearTimeout(timer);
      delete autosaveTimersRef.current[tabId];
    }
    autoSavingTabsRef.current.delete(tabId);
  }, []);

  const getProseRef = useCallback((tabId: string): React.RefObject<HTMLElement | null> => {
    let refObj = proseRefObjs.current[tabId];
    if (!refObj) {
      refObj = {
        get current() {
          return proseRefs.current[tabId] ?? null;
        },
        set current(el: HTMLElement | null) {
          proseRefs.current[tabId] = el;
        },
      };
      proseRefObjs.current[tabId] = refObj;
    }
    return refObj;
  }, []);

  const getDirtyHandler = useCallback(
    (tabId: string) => {
      let fn = dirtyHandlers.current[tabId];
      if (!fn) {
        fn = (dirty: boolean) => {
          updateTab(tabId, (t) => {
            if (!dirty) {
              return t.isDirty ? { ...t, isDirty: false } : t;
            }
            return {
              ...t,
              isDirty: true,
              editVersion: t.editVersion + 1,
              saveStatus: "unsaved",
            };
          });
        };
        dirtyHandlers.current[tabId] = fn;
      }
      return fn;
    },
    [updateTab]
  );

  const getMatchHandler = useCallback(
    (tabId: string) => {
      let fn = matchHandlers.current[tabId];
      if (!fn) {
        fn = (matchState: SearchMatchState) =>
          updateTab(tabId, (t) =>
            t.matchState.currentMatch === matchState.currentMatch &&
            t.matchState.totalMatches === matchState.totalMatches
              ? t
              : { ...t, matchState }
          );
        matchHandlers.current[tabId] = fn;
      }
      return fn;
    },
    [updateTab]
  );

  const getPdfMetaHandler = useCallback(
    (tabId: string) => {
      let fn = pdfMetaHandlers.current[tabId];
      if (!fn) {
        fn = (pdfMeta: PdfMeta) =>
          updateTab(tabId, (t) =>
            t.pdfMeta &&
            t.pdfMeta.pageNum === pdfMeta.pageNum &&
            t.pdfMeta.pageCount === pdfMeta.pageCount &&
            t.pdfMeta.scale === pdfMeta.scale
              ? t
              : { ...t, pdfMeta }
          );
        pdfMetaHandlers.current[tabId] = fn;
      }
      return fn;
    },
    [updateTab]
  );

  const getPptxMetaHandler = useCallback(
    (tabId: string) => {
      let fn = pptxMetaHandlers.current[tabId];
      if (!fn) {
        fn = (pptxMeta: PptxMeta) =>
          updateTab(tabId, (t) =>
            t.pptxMeta &&
            t.pptxMeta.slideIndex === pptxMeta.slideIndex &&
            t.pptxMeta.slideCount === pptxMeta.slideCount &&
            t.pptxMeta.zoom === pptxMeta.zoom &&
            t.pptxMeta.titles.length === pptxMeta.titles.length &&
            t.pptxMeta.titles.every((v, i) => v === pptxMeta.titles[i])
              ? t
              : { ...t, pptxMeta }
          );
        pptxMetaHandlers.current[tabId] = fn;
      }
      return fn;
    },
    [updateTab]
  );

  const getImageMetaHandler = useCallback(
    (tabId: string) => {
      let fn = imageMetaHandlers.current[tabId];
      if (!fn) {
        fn = (imageMeta: ImageMeta) =>
          updateTab(tabId, (t) =>
            t.imageMeta &&
            t.imageMeta.width === imageMeta.width &&
            t.imageMeta.height === imageMeta.height &&
            t.imageMeta.zoomPercent === imageMeta.zoomPercent &&
            t.imageMeta.zoomMode === imageMeta.zoomMode
              ? t
              : { ...t, imageMeta }
          );
        imageMetaHandlers.current[tabId] = fn;
      }
      return fn;
    },
    [updateTab]
  );

  const openWelcomeTab = useCallback(() => {
    const next = createWelcomeTab();
    setTabs((prev) => [...prev, next]);
    setActiveTabId(next.id);
    setJumpOpen(false);
    setShowSearch(false);
  }, [setTabs, setActiveTabId]);

  const loadPath = useCallback(
    async (
      path: string,
      opts?: {
        forceReload?: boolean;
        targetTabId?: string;
        initialSearchQuery?: string;
        openIn?: "primary" | "secondary" | "split" | "canvas";
      }
    ) => {
      const forceReload = Boolean(opts?.forceReload);
      const initialSearchQuery = opts?.initialSearchQuery;
      const openIn = opts?.openIn;
      setBannerError(null);

      // Focus existing tab if this file is already open and we are not forcing reload.
      if (!forceReload && !opts?.targetTabId) {
        const existing = tabsRef.current.find((t) => t.path === path && (t.doc || t.loading));
        if (existing) {
          if (openIn === "split" || openIn === "secondary") {
            if (existing.id === activeTabIdRef.current) {
              setActivePane("primary");
            } else {
              setSplitTabId(existing.id);
              setActivePane("secondary");
            }
          } else if (openIn === "canvas") {
            setActiveTabId(existing.id);
          } else {
            setActiveTabId(existing.id);
            setActivePane("primary");
          }
          if (initialSearchQuery) {
            updateTab(existing.id, (t) => ({ ...t, searchQuery: initialSearchQuery }));
            setShowSearch(true);
            requestAnimationFrame(() => searchInputRef.current?.focus());
          }
          return;
        }
      }

      const active = tabsRef.current.find((t) => t.id === activeTabIdRef.current);
      const reusableActive =
        openIn !== "split" &&
        openIn !== "secondary" &&
        openIn !== "canvas" &&
        active &&
        !active.path &&
        !active.doc &&
        !active.loading &&
        !active.error
          ? active
          : undefined;
      const target = opts?.targetTabId
        ? tabsRef.current.find((t) => t.id === opts.targetTabId)
        : reusableActive;
      if (opts?.targetTabId && (!target || target.loading)) return;
      const loadingTab: FolioTab = {
        ...(target ?? createWelcomeTab()),
        path,
        loading: true,
        loadingPath: path,
        error: null,
        errorPath: null,
        diskChanged: false,
        isDirty: false,
        editVersion: 0,
        saveStatus: "idle",
        searchQuery: initialSearchQuery ?? "",
        matchState: { currentMatch: 0, totalMatches: 0 },
        activeSheetIndex: 0,
        sheetOrder: undefined,
        scrolled: false,
        editMode: forceReload && Boolean(target?.editMode),
      };
      const targetId = loadingTab.id;
      const prevDocIdToClose = target?.doc?.metadata.docId;
      if (target) updateTab(targetId, () => loadingTab);
      else setTabs((prev) => [...prev, loadingTab]);

      // Route to split/secondary/primary/canvas appropriately.
      if (openIn === "split" || openIn === "secondary") {
        setSplitTabId(targetId);
        setActivePane("secondary");
        setCanvasMode(false);
      } else if (openIn === "canvas") {
        // Stay on Workspace Canvas so user sees the new card appear.
      } else if (!forceReload || active?.id === targetId) {
        setActiveTabId(targetId);
        setActivePane("primary");
      }
      setJumpOpen(false);
      if (initialSearchQuery) {
        setShowSearch(true);
      }

      try {
        const next = await openDocument(path);
        const stillExists = liveTabIdsRef.current.has(targetId);
        if (!stillExists || !mountedRef.current) {
          void closeDocument(next.metadata.docId).catch(() => {});
          return;
        }
        if (prevDocIdToClose) {
          void closeDocument(prevDocIdToClose).catch(() => {});
        }
        setTabs((prev) =>
          prev.map((t) =>
            t.id === targetId
              ? {
                  ...t,
                  path,
                  doc: next,
                  editMode: next.initial.kind === "json" ? true : t.editMode,
                  loading: false,
                  loadingPath: null,
                  error: null,
                  errorPath: null,
                  activeSheetIndex: 0,
                  isDirty: false,
                  editVersion: 0,
                  saveStatus: "idle",
                  diskChanged: false,
                  zoomPercent: forceReload ? t.zoomPercent : 100,
                }
              : t
          )
        );
        if (initialSearchQuery) {
          setShowSearch(true);
          requestAnimationFrame(() => searchInputRef.current?.focus());
        }
        setRecentFiles((prev) => {
          const updated = [path, ...prev.filter((p) => p !== path)].slice(0, MAX_RECENT_FILES);
          saveRecentFiles(updated);
          return updated;
        });
        setRecentMeta((prev) => {
          const updated = {
            ...prev,
            [path]: {
              openedAt: Date.now(),
              sizeBytes: next.metadata.sizeBytes,
              kind: next.metadata.kind,
            },
          };
          saveRecentFilesMeta(updated);
          return updated;
        });
      } catch (err) {
        if (!mountedRef.current || !liveTabIdsRef.current.has(targetId)) return;
        if (prevDocIdToClose) void closeDocument(prevDocIdToClose).catch(() => {});
        const friendly = describeOpenError(err);
        setTabs((prev) =>
          prev.map((t) =>
            t.id === targetId
              ? {
                  ...t,
                  doc: null,
                  loading: false,
                  loadingPath: null,
                  error: friendly,
                  errorPath: path,
                }
              : t
          )
        );
      }
    },
    [setTabs, setActiveTabId, updateTab]
  );

  const closeWindow = useCallback(() => {
    void getCurrentWindow().close().catch((err) => setBannerError(formatError(err)));
  }, []);

  const performCloseTab = useCallback(
    (tabId: string) => {
      const target = tabsRef.current.find((t) => t.id === tabId);
      if (target?.doc) {
        void closeDocument(target.doc.metadata.docId).catch(() => {});
      }
      cleanupTabRefs(tabId);

      const index = tabsRef.current.findIndex((t) => t.id === tabId);
      if (index < 0) return;
      const remaining = tabsRef.current.filter((t) => t.id !== tabId);
      if (!remaining.length) remaining.push(createWelcomeTab());
      setTabs(() => remaining);
      if (splitTabIdRef.current === tabId) {
        setSplitTabId(null);
        setActivePane("primary");
      }
      if (activeTabIdRef.current === tabId) {
        const nextActive = remaining[Math.min(index, remaining.length - 1)];
        setActiveTabId(nextActive.id);
        if (splitTabIdRef.current === nextActive.id) {
          setSplitTabId(null);
          setActivePane("primary");
        }
      }
      setPendingCloseTabId(null);
      setJumpOpen(false);
      if (closingWindowRef.current) closeWindow();
    },
    [cleanupTabRefs, setTabs, setActiveTabId, closeWindow]
  );

  const requestCloseTab = useCallback(
    (tabId: string) => {
      const target = tabsRef.current.find((t) => t.id === tabId);
      if (!target || savingRef.current) return;
      if (tabsRef.current.length === 1 && !target.path && !target.doc && !target.error && !target.loading) {
        closeWindow();
        return;
      }
      if (target.isDirty && target.doc) {
        setActiveTabId(tabId);
        setPendingCloseTabId(tabId);
        return;
      }
      performCloseTab(tabId);
    },
    [performCloseTab, setActiveTabId, closeWindow]
  );

  const announceSave = useCallback((res: SaveResponse) => {
    if (res.backupPath) {
      setToast(`Saved, original backed up to ${shortBackupLabel(res.backupPath)}`);
    } else {
      const { name } = splitDisplayPath(res.savedPath);
      setToast(`Saved ${name} (${formatBytes(res.bytesWritten)})`);
    }
  }, []);

  const getSaveHandle = useCallback((tab: FolioTab): EditorSaveHandle | null => {
    if (!tab.doc) return null;
    switch (tab.doc.initial.kind) {
      case "json":
        return jsonRefs.current[tab.id] ?? null;
      case "pdf":
        return pdfRefs.current[tab.id] ?? null;
      case "tabular":
        return tabularRefs.current[tab.id] ?? null;
      case "pptx":
        return pptxRefs.current[tab.id] ?? null;
      case "image":
        return imageRefs.current[tab.id] ?? null;
      default:
        return editorRefs.current[tab.id] ?? null;
    }
  }, []);

  const clearAutosaveTimer = useCallback((tabId: string) => {
    const timer = autosaveTimersRef.current[tabId];
    if (timer) {
      clearTimeout(timer);
      delete autosaveTimersRef.current[tabId];
    }
  }, []);

  const handleSave = useCallback(
    async (
      saveAs = false,
      tabIdOverride?: string,
      opts?: { silent?: boolean }
    ): Promise<boolean> => {
      const silent = Boolean(opts?.silent) && !saveAs;
      const targetId = tabIdOverride ?? activeTabIdRef.current;
      const tab = tabsRef.current.find((t) => t.id === targetId);
      if (!tab?.doc || tab.loading) return false;
      if (silent && (captureMode || !tab.isDirty || tab.editVersion === 0)) return false;
      if (savingRef.current || autoSavingTabsRef.current.has(targetId)) return false;

      const handle = getSaveHandle(tab);
      if (!handle) {
        if (!silent && !tab.editMode) {
          setToast("Switch to Edit mode (Cmd+E) to save edits.");
        }
        return false;
      }

      clearAutosaveTimer(targetId);
      const versionAtStart = tab.editVersion;

      if (silent) {
        autoSavingTabsRef.current.add(targetId);
        updateTab(targetId, (t) => ({ ...t, saveStatus: "saving" }));
      } else {
        savingRef.current = true;
        setSaving(true);
        setBannerError(null);
        updateTab(targetId, (t) => ({ ...t, saveStatus: "saving" }));
      }

      try {
        let saveAsPath: string | undefined;
        if (saveAs) {
          const cfg = saveDialogConfig(tab.doc.metadata.kind, tab.path);
          const chosen = await promptSaveAs(cfg);
          if (!chosen) {
            updateTab(targetId, (t) => ({
              ...t,
              saveStatus: t.isDirty ? "unsaved" : "idle",
            }));
            return false;
          }
          saveAsPath = chosen;
        }
        const res = await handle.save(saveAsPath);
        if (res) {
          updateTab(targetId, (t) => {
            const editedDuringSave = t.editVersion > versionAtStart;
            return {
              ...t,
              isDirty: editedDuringSave,
              saveStatus: editedDuringSave ? "unsaved" : "saved",
              diskChanged: false,
            };
          });
          // Reload when Save As changes path, or for tabular/docx manual saves.
          // Silent autosave keeps the rich editor mounted so cursor and undo stay intact.
          if (
            saveAsPath ||
            (!silent && (tab.doc.initial.kind === "tabular" || tab.doc.initial.kind === "docx"))
          ) {
            await loadPath(res.savedPath, { targetTabId: tab.id, forceReload: true });
          }
          if (!silent) {
            announceSave(res);
          }
          return true;
        }
        updateTab(targetId, (t) => ({
          ...t,
          saveStatus: t.isDirty ? "unsaved" : "idle",
        }));
        return false;
      } catch (err) {
        updateTab(targetId, (t) => ({ ...t, saveStatus: "error" }));
        if (!silent) {
          setBannerError(formatError(err));
        }
        return false;
      } finally {
        if (silent) {
          autoSavingTabsRef.current.delete(targetId);
        } else {
          savingRef.current = false;
          setSaving(false);
        }
      }
    },
    [captureMode, clearAutosaveTimer, getSaveHandle, updateTab, announceSave, loadPath]
  );

  // Debounced autosave (~900ms) for editable text documents.
  // Respects the Autosave toggle in Settings, never runs in capture mode, and never touches untouched files.
  useEffect(() => {
    if (captureMode) return;
    const timers = autosaveTimersRef.current;

    for (const tab of tabs) {
      const supportsAutosave =
        tab.doc?.initial.kind === "markdown" || tab.doc?.initial.kind === "docx" ||
        (tab.doc?.initial.kind === "json" && !tab.doc.initial.invalid && tab.saveStatus === "unsaved");
      const shouldSchedule =
        themeSettings.autosaveEnabled &&
        supportsAutosave &&
        tab.editMode &&
        tab.isDirty &&
        tab.editVersion > 0;

      if (!shouldSchedule) {
        if (timers[tab.id]) {
          clearTimeout(timers[tab.id]);
          delete timers[tab.id];
        }
        continue;
      }

      if (timers[tab.id]) {
        clearTimeout(timers[tab.id]);
      }
      const tabId = tab.id;
      timers[tabId] = setTimeout(() => {
        delete timers[tabId];
        void handleSave(false, tabId, { silent: true });
      }, AUTOSAVE_DELAY_MS);
    }
  }, [tabs, captureMode, themeSettings.autosaveEnabled, handleSave]);

  useEffect(() => {
    const timers = autosaveTimersRef.current;
    return () => {
      for (const id of Object.keys(timers)) {
        clearTimeout(timers[id]);
        delete timers[id];
      }
    };
  }, []);

  const pickFile = useCallback(
    async (defaultPath?: string, targetTabId?: string) => {
      if (pickingRef.current) return;
      pickingRef.current = true;
      setBannerError(null);
      const filters = [{ name: "Documents", extensions: [...SUPPORTED_EXTENSIONS] }];
      try {
        let selected: string | string[] | null;
        try {
          selected = await open({
            multiple: !targetTabId,
            ...(defaultPath ? { defaultPath } : {}),
            filters,
          });
        } catch {
          if (!defaultPath) throw new Error("Unable to open file picker.");
          selected = await open({ multiple: !targetTabId, filters });
        }
        if (Array.isArray(selected)) {
          await Promise.all(selected.map((path) => loadPath(path)));
        } else if (selected) {
          await loadPath(selected, targetTabId ? { targetTabId } : undefined);
        }
      } catch (err) {
        setBannerError(formatError(err));
      } finally {
        pickingRef.current = false;
      }
    },
    [loadPath]
  );

  const browseSamples = useCallback(async () => {
    let dir: string | null = null;
    try {
      dir = await getSamplesDir();
    } catch {
      dir = null;
    }
    await pickFile(dir ?? undefined);
  }, [pickFile]);

  const clearRecentFiles = useCallback(() => {
    setRecentFiles([]);
    saveRecentFiles([]);
    setRecentMeta({});
    saveRecentFilesMeta({});
  }, []);

  const cycleTheme = useCallback(() => {
    setThemeSettings((prev) => {
      const nextMode = cycleThemeMode(prev.themeMode);
      setToast(`Theme: ${themeModeLabel(nextMode)}`);
      return { ...prev, themeMode: nextMode };
    });
  }, []);

  const getContextText = useCallback(() => {
    if (activeDoc?.initial.kind === "json") return activeDoc.initial.raw;
    const sel = window.getSelection()?.toString().trim();
    if (sel) return sel;
    const proseEl = proseRefs.current[currentTabId];
    if (proseEl) return proseEl.innerText;
    return activeDoc ? `Document: ${activeDoc.metadata.fileName} (${activeDoc.metadata.kind})` : "";
  }, [currentTabId, activeDoc]);

  const handleCopyStyledHtml = useCallback(() => {
    const proseEl = proseRefs.current[currentTabId];
    if (!proseEl) return;
    void copyStyledHtml(proseEl).then(
      () => setToast("Copied styled HTML to clipboard."),
      () => setBannerError("Clipboard permission denied.")
    );
  }, [currentTabId]);

  const showFind = () => {
    setJumpOpen(false);
    setAiOpen(false);
    setSettingsOpen(false);
    setToolsOpen(false);
    if (jsonRefs.current[currentTabId]) {
      jsonRefs.current[currentTabId]?.find();
      return;
    }
    setShowSearch(true);
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  };

  const dismissFind = useCallback(
    (restoreFocus = false) => {
      const id = activeTabIdRef.current;
      setShowSearch(false);
      updateTab(id, (tab) => ({
        ...tab, searchQuery: "", matchState: { currentMatch: 0, totalMatches: 0 },
      }));
      if (restoreFocus) {
        requestAnimationFrame(() => {
          scrollRefs.current[id]?.focus({ preventScroll: true });
        });
      }
    },
    [updateTab]
  );

  const navigateMatch = (previous: boolean) => {
    const id = activeTabIdRef.current;
    const nav = pdfRefs.current[id] ?? pptxRefs.current[id] ??
      tabularRefs.current[id] ?? richNavRefs.current[id];
    if (previous) nav?.prevMatch();
    else nav?.nextMatch();
  };
  const handleNextMatch = () => navigateMatch(false);
  const handlePrevMatch = () => navigateMatch(true);

  const toggleEdit = () => {
    const tab = tabsRef.current.find((t) => t.id === activeTabIdRef.current);
    if (!tab?.doc || savingRef.current) return;
    if (tab.editMode && tab.isDirty) {
      const supportsAutosave =
        tab.doc.initial.kind === "markdown" || tab.doc.initial.kind === "docx";
      if (supportsAutosave && !captureMode) {
        void handleSave(false, tab.id, { silent: true }).then((ok) => {
          if (ok) {
            pendingEditRestoreRef.current = tab.id;
            updateTab(tab.id, (t) => ({ ...t, editMode: false }));
          } else {
            setToast("Unable to save changes before exiting Edit mode.");
          }
        });
        return;
      }
      setToast("Save your changes before switching to Read mode.");
      return;
    }
    if (!tab.editMode) {
      const scroller = scrollRefs.current[tab.id];
      if (scroller) {
        const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
        editScrollPositionsRef.current[tab.id] = {
          scrollTop: scroller.scrollTop,
          ratio: scroller.scrollTop / maxScroll,
        };
      }
    } else {
      pendingEditRestoreRef.current = tab.id;
    }
    updateTab(tab.id, (t) => ({ ...t, editMode: !t.editMode }));
  };

  useEffect(() => {
    if (!effectiveActiveTab.editMode) {
      setEditorInspectorState(null);
      setEditorInspectorActions(null);
    }
  }, [currentTabId, effectiveActiveTab.editMode]);

  useEffect(() => {
    if (effectiveActiveTab.editMode) return;
    const pendingId = pendingEditRestoreRef.current;
    if (!pendingId || pendingId !== currentTabId) return;
    pendingEditRestoreRef.current = null;
    const saved = editScrollPositionsRef.current[pendingId];
    if (!saved) return;
    const raf = requestAnimationFrame(() => {
      const el = scrollRefs.current[pendingId];
      if (!el) return;
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      if (maxScroll <= 0) return;
      const targetTop =
        Number.isFinite(saved.ratio) && saved.scrollTop > 0
          ? saved.ratio * maxScroll
          : Math.min(saved.scrollTop, maxScroll);
      el.scrollTop = Math.min(maxScroll, Math.max(0, targetTop));
    });
    return () => cancelAnimationFrame(raf);
  }, [currentTabId, effectiveActiveTab.editMode]);

  useEffect(() => {
    const pending = pendingZoomScrollRef.current;
    if (!pending || pending.tabId !== currentTabId) return;
    pendingZoomScrollRef.current = null;
    const raf = requestAnimationFrame(() => {
      const el = scrollRefs.current[pending.tabId];
      if (!el) return;
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      el.scrollTop = pending.ratio * maxScroll;
    });
    return () => cancelAnimationFrame(raf);
  }, [currentTabId, effectiveActiveTab.zoomPercent]);

  const handleZoom = useCallback(
    (action: "in" | "out" | "reset") => {
      const tab = tabsRef.current.find((t) => t.id === activeTabIdRef.current);
      if (!tab?.doc) return;
      const kind = tab.doc.initial.kind;
      if (kind === "pdf") {
        const handle = pdfRefs.current[tab.id];
        if (action === "in") handle?.zoomIn();
        else if (action === "out") handle?.zoomOut();
        else handle?.resetZoom();
      } else if (kind === "pptx") {
        const handle = pptxRefs.current[tab.id];
        if (action === "in") handle?.zoomIn();
        else if (action === "out") handle?.zoomOut();
        else handle?.resetZoom();
      } else if (kind === "image") {
        const handle = imageRefs.current[tab.id];
        if (action === "in") handle?.zoomIn();
        else if (action === "out") handle?.zoomOut();
        else handle?.resetZoom();
      } else {
        const scroller = scrollRefs.current[tab.id];
        if (scroller && (kind === "markdown" || kind === "docx")) {
          const maxScroll = Math.max(1, scroller.scrollHeight - scroller.clientHeight);
          pendingZoomScrollRef.current = {
            tabId: tab.id,
            ratio: scroller.scrollTop / maxScroll,
          };
        }
        updateTab(tab.id, (t) => {
          const next =
            action === "reset"
              ? 100
              : action === "in"
                ? Math.min(240, t.zoomPercent + 10)
                : Math.max(60, t.zoomPercent - 10);
          return { ...t, zoomPercent: next };
        });
      }
    },
    [updateTab]
  );

  const toggleFormatSidebar = useCallback(() => {
    const tab = tabsRef.current.find((t) => t.id === activeTabIdRef.current);
    const kind = tab?.doc?.initial.kind;
    if (kind === "pdf" && tab) {
      pdfRefs.current[tab.id]?.toggleThumbs();
    } else if (kind === "pptx" && tab) {
      pptxRefs.current[tab.id]?.toggleThumbs();
    } else {
      setSidebarOpen((v) => !v);
    }
  }, []);

  const toggleSplitView = useCallback(() => {
    if (splitTabIdRef.current) {
      setSplitTabId(null);
      setActivePane("primary");
      return;
    }
    const list = tabsRef.current;
    const primaryId = activeTabIdRef.current;
    const other = list.find((t) => t.id !== primaryId);
    if (other) {
      setSplitTabId(other.id);
      setActivePane("primary");
    } else {
      const next = createWelcomeTab();
      setTabs((prev) => [...prev, next]);
      setSplitTabId(next.id);
      setActivePane("secondary");
    }
    setSplitRatio(0.5);
  }, [setTabs]);

  const toggleFocusMode = useCallback(() => {
    setFocusMode((prev) => {
      if (!prev) {
        sidebarBeforeFocusRef.current = sidebarOpen;
        setSettingsOpen(false);
        setAiOpen(false);
        setJumpOpen(false);
        setShowSearch(false);
        setSidebarOpen(false);
        return true;
      }
      if (!isCompactViewportRef.current) {
        setSidebarOpen(sidebarBeforeFocusRef.current);
      }
      return false;
    });
  }, [sidebarOpen]);

  const openPalette = useCallback((mode: PaletteMode) => {
    setGlobalSearchOpen(false);
    setExportModalOpen(false);
    setShortcutsOpen(false);
    setSettingsOpen(false);
    setAiOpen(false);
    setJumpOpen(false);
    setPaletteMode(mode);
    setPaletteOpen(true);
  }, []);

  const handleSplitPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingSplit(true);
  };

  const handleSplitPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingSplit) return;
    const rect = tabPanelsRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const next = (e.clientX - rect.left) / rect.width;
    setSplitRatio(Math.min(0.75, Math.max(0.25, next)));
  };

  const handleSplitPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingSplit) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    setDraggingSplit(false);
  };

  const exportActiveDocumentHtml = useCallback(async (): Promise<SaveResponse | null> => {
    const id = activeTabIdRef.current;
    const tab = tabsRef.current.find((t) => t.id === id);
    if (!tab?.doc) return null;

    if (tab.doc.initial.kind === "pptx") {
      const html = buildPptxStandaloneHtml(tab.doc.metadata.fileName, tab.doc.initial.slides);
      return exportHtml(html);
    }

    const prose =
      proseRefs.current[id] ??
      scrollRefs.current[id]?.querySelector<HTMLElement>(".md-preview-col article, .ProseMirror");
    if (!prose) {
      throw new Error("Open a Markdown, Word, or PowerPoint document to export HTML.");
    }
    const html = '<!doctype html><meta charset="utf-8">' + buildInlineStyledHtml(prose);
    return exportHtml(html);
  }, []);

  const handleSelectSearchHit = useCallback(
    (hit: GlobalSearchHit, query: string) => {
      const trimmed = query.trim();
      const existing = tabsRef.current.find(
        (t) =>
          (hit.docId && t.doc?.metadata.docId === hit.docId) ||
          (hit.path && t.path === hit.path)
      );
      if (existing) {
        setActiveTabId(existing.id);
        updateTab(existing.id, (t) => ({ ...t, searchQuery: trimmed }));
        setShowSearch(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return;
      }
      void loadPath(hit.path, { initialSearchQuery: trimmed });
    },
    [setActiveTabId, updateTab, loadPath]
  );

  const toggleChat = useCallback(() => {
    setSettingsOpen(false);
    setToolsOpen(false);
    setPaletteOpen(false);
    setJumpOpen(false);
    setAiOpen(open => !open);
  }, []);

  const [pendingCitation, setPendingCitation] = useState<{ path: string; page: number; snippet: string }>();
  useEffect(() => {
    if (!pendingCitation) return;
    const tab = tabs.find(t => t.path === pendingCitation.path);
    if (tab?.error) setPendingCitation(undefined);
    if (!tab?.pdfMeta?.pageCount) return;
    pdfRefs.current[tab.id]?.cite(pendingCitation.page, pendingCitation.snippet);
    setPendingCitation(undefined);
  }, [pendingCitation, tabs]);

  const followCitation = (citation: DocCitation) => {
    const tab = tabs.find(t => t.doc?.metadata.docId === citation.docId);
    if (!tab) {
      setToast("Source closed or reloaded. Re-index and ask again.");
      return;
    }
    const { id } = tab;
    setCanvasMode(false);
    setAiOpen(false);
    if (id === effectiveSplitTab?.id) setSplitTabId(currentTabId);
    setActivePane("primary");
    setActiveTabId(id);
    const sheet = tab.doc?.metadata.sheets.find(s => s.name === citation.sheetName);
    updateTab(id, t => ({ ...t, searchQuery: "", activeSheetIndex: sheet?.index ?? t.activeSheetIndex }));
    requestAnimationFrame(() => {
      const panel = scrollRefs.current[id];
      panel?.focus({ preventScroll: true });
      if (citation.page !== undefined) {
        pdfRefs.current[id]?.cite(citation.page, citation.snippet ?? "");
      } else if (citation.slideIndex !== undefined) {
        pptxRefs.current[id]?.jumpToSlide(citation.slideIndex + 1);
      } else if (citation.headingIndex !== undefined) {
        const root = proseRoot(panel);
        const heading = (citation.headingId && root?.querySelector(`#${CSS.escape(citation.headingId)}`))
          || root?.querySelectorAll(headingSelector)[citation.headingIndex];
        if (heading && panel) {
          if (tab.editMode) heading.scrollIntoView({ block: "center" });
          else {
            // The translucent toolbar overlays the first part of the scroll panel.
            const inset = parseFloat(getComputedStyle(panel).paddingTop) + 16;
            panel.scrollTop += heading.getBoundingClientRect().top - panel.getBoundingClientRect().top - inset;
          }
        }
      } else if (!sheet && panel) {
        panel.scrollTop = 0;
      }
    });
  };

  // Keep the native listeners installed while React state changes.
  const runAction = useEffectEvent((action: string) => {
    if (pendingCloseTabId) return;
    if (
      shortcutsOpen &&
      !action.endsWith("shortcuts") &&
      action !== "command-palette" &&
      action !== "global-search" &&
      action !== "export"
    ) {
      return;
    }
    const id = activeTabIdRef.current;
    const list = tabsRef.current;
    switch (action) {
      case "global-search":
        setPaletteOpen(false);
        setExportModalOpen(false);
        setShortcutsOpen(false);
        setSettingsOpen(false);
        setAiOpen(false);
        setJumpOpen(false);
        setGlobalSearchOpen(true);
        break;
      case "export":
        setPaletteOpen(false);
        setGlobalSearchOpen(false);
        setShortcutsOpen(false);
        setSettingsOpen(false);
        setAiOpen(false);
        setToolsOpen(false);
        setFileInfoOpen(false);
        setJumpOpen(false);
        if (activeDoc?.initial.kind === "json") {
          jsonRefs.current[currentTabId]?.convert();
        } else {
          setExportModalMode(activeDoc ? "single" : "batch");
          setExportModalGroupId(null);
          setExportModalOpen(true);
        }
        break;
      case "file-info":
        setPaletteOpen(false);
        setExportModalOpen(false);
        setGlobalSearchOpen(false);
        setShortcutsOpen(false);
        setSettingsOpen(false);
        setAiOpen(false);
        setToolsOpen(false);
        setJumpOpen(false);
        setFileInfoOpen((v) => !v);
        break;
      case "copy-styled-html": handleCopyStyledHtml(); break;
      case "new-tab": openWelcomeTab(); break;
      case "open-file": void pickFile(); break;
      case "command-palette": openPalette("commands"); break;
      case "quick-switcher": openPalette("switcher"); break;
      case "toggle-split":
        setCanvasMode(false);
        toggleSplitView();
        break;
      case "toggle-canvas":
        setPaletteOpen(false);
        setExportModalOpen(false);
        setShortcutsOpen(false);
        setSettingsOpen(false);
        setAiOpen(false);
        setToolsOpen(false);
        setJumpOpen(false);
        setCanvasMode((v) => !v);
        break;
      case "toggle-focus": toggleFocusMode(); break;
      case "save": case "save-as": void handleSave(action === "save-as"); break;
      case "close-tab": requestCloseTab(id); break;
      case "close-window": case "quit": closeWindow(); break;
      case "print":
        if (activeDoc) void Promise.resolve(window.print()).catch((err) => setBannerError(formatError(err)));
        break;
      case "export-html": {
        void exportActiveDocumentHtml()
          .then((res) => {
            if (res) announceSave(res);
          })
          .catch((err) => setBannerError(formatError(err)));
        break;
      }
      case "document-chat": toggleChat(); break;
      case "connect-ai":
        setPaletteOpen(false);
        setSettingsOpen(false);
        setAiOpen(false);
        setToolsOpen(false);
        setConnectAiGroupScope(null);
        setConnectAiScopeMode(activeDoc && effectiveActiveTab.path ? "file" : "all");
        setConnectAiOpen(true);
        break;
      case "about":
        setPaletteOpen(false);
        setSettingsOpen(false);
        setAboutTab("overview");
        setAboutOpen(true);
        break;
      case "help-acknowledgements":
        setPaletteOpen(false);
        setSettingsOpen(false);
        setAboutTab("acknowledgements");
        setAboutOpen(true);
        break;
      case "settings": setPaletteOpen(false); setAiOpen(false); setToolsOpen(false); setSettingsOpen(true); break;
      case "document-tools":
        setPaletteOpen(false);
        setExportModalOpen(false);
        setGlobalSearchOpen(false);
        setShortcutsOpen(false);
        setSettingsOpen(false);
        setAiOpen(false);
        setJumpOpen(false);
        setToolsInitialId(null);
        setToolsOpen((v) => !v);
        break;
      case "find": showFind(); break;
      case "find-next": case "find-previous":
        if (!showSearch || !effectiveActiveTab.searchQuery) showFind();
        else navigateMatch(action === "find-previous");
        break;
      case "toggle-edit": toggleEdit(); break;
      case "select-all": performScopedSelectAll(document); break;
      case "toggle-sidebar":
        if (focusModeRef.current) {
          setFocusMode(false);
          setSidebarOpen(true);
        } else {
          setSidebarOpen((v) => !v);
        }
        break;
      case "toggle-inspector":
        toggleInspectorPanel();
        break;
      case "preview-fit":
      case "preview-desktop":
      case "preview-tablet":
      case "preview-phone":
      case "preview-custom": {
        const activeTab = list.find((t) => t.id === id);
        if (!activeTab) break;
        const preset = action.slice("preview-".length) as ResponsivePreset;
        updateResponsiveForTab(activeTab.id, activeTab.path, (prev) => ({ ...prev, preset }));
        break;
      }
      case "preview-rotate": {
        const activeTab = list.find((t) => t.id === id);
        if (!activeTab) break;
        updateResponsiveForTab(activeTab.id, activeTab.path, toggleResponsiveOrientation);
        break;
      }
      case "zoom-in": handleZoom("in"); break;
      case "zoom-out": handleZoom("out"); break;
      case "actual-size": handleZoom("reset"); break;
      case "appearance": cycleTheme(); break;
      case "shortcuts": case "help-shortcuts": setPaletteOpen(false); setShortcutsOpen((v) => !v); break;
      case "previous-tab": case "next-tab": {
        const index = list.findIndex((t) => t.id === id);
        const step = action === "next-tab" ? 1 : -1;
        setActiveTabId(list[(index + step + list.length) % list.length].id);
        break;
      }
    }
  });

  // Listen to Tauri file-open, menu, live-reload, and drag-drop events.
  useEffect(() => {
    let cancelled = false;
    const unlisteners: Array<() => void> = [];

    const register = (promise: Promise<() => void>) => {
      void promise
        .then((fn) => {
          if (cancelled) fn();
          else unlisteners.push(fn);
        })
        .catch(() => {
          // Plain browser preview outside Tauri.
        });
    };

    const openMany = (paths: string[]) => {
      for (const p of paths) {
        if (typeof p === "string" && p.trim()) {
          void loadPath(p);
        }
      }
    };

    // Subscribe first. A StrictMode cleanup must never consume the launch queue.
    const drain = async () => {
      if (cancelled) return;
      const paths = await drainPendingOpens().catch(() => []);
      if (!cancelled) openMany(paths);
    };
    const opened = listen<string[]>("documents-opened", ({ payload }) => {
      if (cancelled) return;
      if (Array.isArray(payload)) openMany(payload);
      void drain();
    });
    register(opened);
    register(
      listen<string | string[]>("folio://open-file", ({ payload }) => {
        if (!cancelled) openMany(Array.isArray(payload) ? payload : [payload]);
      })
    );
    void opened.then(drain, drain);

    register(listen<string>("folio://menu", ({ payload }) => {
      if (!cancelled) runAction(payload);
    }));
    register(listen("menu:command-palette", () => {
      if (!cancelled) runAction("command-palette");
    }));
    register(listen("menu:global-search", () => {
      if (!cancelled) runAction("global-search");
    }));
    register(listen("menu:export", () => {
      if (!cancelled) runAction("export");
    }));
    register(listen("close-tab", () => {
      if (!cancelled) runAction("close-tab");
    }));
    register(getCurrentWindow().onCloseRequested((event) => {
      const dirty = tabsRef.current.find((tab) => tab.isDirty);
      if (cancelled || savingRef.current || dirty) event.preventDefault();
      if (cancelled || savingRef.current || !dirty) return;
      closingWindowRef.current = true;
      requestCloseTab(dirty.id);
    }));

    register(
      listen<FileChangedPayload>("folio://file-changed", (ev) => {
        if (cancelled) return;
        const payload = ev.payload;
        const match = tabsRef.current.find(
          (t) =>
            (t.doc && t.doc.metadata.docId === payload.doc_id) ||
            (t.path && t.path === payload.path)
        );
        if (!match) return;
        if (match.isDirty) {
          updateTab(match.id, (t) => ({ ...t, diskChanged: true }));
        } else if (match.path) {
          void loadPath(match.path, { forceReload: true, targetTabId: match.id });
          setToast(`Reloaded ${splitDisplayPath(match.path).name} from disk.`);
        }
      })
    );

    const resolveFileDropZone = (rawPos?: { x: number; y: number }): { zone: FileDropZone; clientX: number; clientY: number } => {
      const dpr = window.devicePixelRatio || 1;
      const clientX = rawPos ? rawPos.x / dpr : window.innerWidth / 2;
      const clientY = rawPos ? rawPos.y / dpr : window.innerHeight / 2;

      if (canvasModeRef.current) {
        return { zone: "canvas", clientX, clientY };
      }
      const stripRect = tabStripRef.current?.getBoundingClientRect();
      if (stripRect && clientY >= stripRect.top && clientY <= stripRect.bottom) {
        return { zone: "tabs", clientX, clientY };
      }
      const panelsRect = tabPanelsRef.current?.getBoundingClientRect();
      if (
        panelsRect &&
        clientX >= panelsRect.left &&
        clientX <= panelsRect.right &&
        clientY >= panelsRect.top &&
        clientY <= panelsRect.bottom
      ) {
        const relX = (clientX - panelsRect.left) / Math.max(1, panelsRect.width);
        if (splitTabIdRef.current) {
          return { zone: relX < 0.5 ? "left" : "right", clientX, clientY };
        }
        if (relX >= 0.65) {
          return { zone: "split-edge", clientX, clientY };
        }
      }
      return { zone: "default", clientX, clientY };
    };

    register(
      getCurrentWindow().onDragDropEvent((ev) => {
        if (cancelled || draggingTabIdRef.current) return;
        if (ev.payload.type === "enter" || ev.payload.type === "over") {
          setIsDragging(true);
          const { zone } = resolveFileDropZone(ev.payload.position);
          setFileDropZone(zone);
        } else if (ev.payload.type === "leave") {
          setIsDragging(false);
          setFileDropZone("none");
        } else if (ev.payload.type === "drop") {
          const { zone, clientX, clientY } = resolveFileDropZone(ev.payload.position);
          setIsDragging(false);
          setFileDropZone("none");
          const dropped = ev.payload.paths;
          if (!dropped.length) return;
          const supported = dropped.filter(isSupportedFile);
          if (supported.length === 0) {
            const { name } = splitDisplayPath(dropped[dropped.length - 1]);
            setBannerError(
              `Unsupported file type: ${name}. Supported formats: JSON, Markdown, Word (.docx), PDF, Spreadsheets, PPTX, and Images.`
            );
            return;
          }
          if (zone === "canvas") {
            supported.forEach((filePath, idx) => {
              workspaceCanvasRef.current?.reserveSlotAtClientPoint(
                filePath,
                clientX + idx * 36,
                clientY + idx * 36
              );
              void loadPath(filePath, { openIn: "canvas" });
            });
          } else if (zone === "split-edge" || zone === "right") {
            const [first, ...rest] = supported;
            void loadPath(first, { openIn: "split" });
            for (const p of rest) void loadPath(p);
          } else if (zone === "left") {
            const [first, ...rest] = supported;
            void loadPath(first, { openIn: "primary" });
            for (const p of rest) void loadPath(p);
          } else {
            openMany(supported);
          }
        }
      })
    );

    return () => {
      cancelled = true;
      for (const fn of unlisteners) fn();
      for (const tab of tabsRef.current) {
        if (tab.doc) {
          void closeDocument(tab.doc.metadata.docId).catch(() => {});
        }
      }
    };
  }, [loadPath, requestCloseTab, updateTab]);

  const isInternalTabDrag = useCallback((e: DragEvent<HTMLElement>) => {
    const types = e.dataTransfer?.types;
    return Boolean(
      draggingTabIdRef.current || (types && Array.from(types).includes(TAB_DRAG_MIME))
    );
  }, []);

  const handleHtmlDragEnter = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      if (isInternalTabDrag(e)) return;
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      htmlDragDepth.current += 1;
      setIsDragging(true);
    },
    [isInternalTabDrag]
  );

  const handleHtmlDragOver = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      if (isInternalTabDrag(e)) return;
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      setIsDragging(true);
    },
    [isInternalTabDrag]
  );

  const handleHtmlDragLeave = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      if (isInternalTabDrag(e)) return;
      if (!e.dataTransfer?.types?.includes("Files")) return;
      htmlDragDepth.current = Math.max(0, htmlDragDepth.current - 1);
      if (htmlDragDepth.current === 0) {
        setIsDragging(false);
      }
    },
    [isInternalTabDrag]
  );

  const handleHtmlDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      if (isInternalTabDrag(e)) {
        draggingTabIdRef.current = null;
        setDraggedTabId(null);
        setDropTargetTab(null);
        return;
      }
      e.preventDefault();
      htmlDragDepth.current = 0;
      setIsDragging(false);
    },
    [isInternalTabDrag]
  );

  // Complete keyboard navigation & Quick Look Space-bar.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const editable = isEditableElement(e.target);
      const active =
        tabsRef.current.find((t) => t.id === activeTabIdRef.current) ?? tabsRef.current[0];

      // Allow modals/palettes to handle Escape themselves via capture listeners.
      if (
        pendingCloseTabId ||
        shortcutsOpen ||
        paletteOpenRef.current ||
        globalSearchOpen ||
        exportModalOpen
      ) {
        return;
      }

      if (mod) {
        const action = shortcutAction(e, { editable });
        if (action) {
          e.preventDefault();
          runAction(action);
          return;
        }
      }
      if (mod && !e.shiftKey && !e.altKey && e.key >= "1" && e.key <= "9") {
        const targetIdx = parseInt(e.key, 10) - 1;
        const target = tabsRef.current[targetIdx];
        if (target) {
          e.preventDefault();
          setActiveTabId(target.id);
        }
        return;
      }

      if (mod && e.altKey && (key === "0" || e.code === "Digit0")) {
        e.preventDefault();
        runAction("toggle-inspector");
      } else if (mod && e.altKey && key === "g" && active?.doc) {
        e.preventDefault();
        setJumpOpen((v) => !v);
      } else if ((mod && e.key === "/") || (!mod && !e.altKey && e.key === "?" && !editable)) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (e.key === "Escape") {
        const hadOverlay =
          showSearchRef.current ||
          jumpOpenRef.current ||
          settingsOpenRef.current ||
          aiOpenRef.current ||
          toolsOpenRef.current;
        const wasSearchOpen = showSearchRef.current;
        dismissFind(wasSearchOpen);
        setJumpOpen(false);
        setSettingsOpen(false);
        setAiOpen(false);
        setToolsOpen(false);
        if (!hadOverlay && focusModeRef.current) {
          toggleFocusMode();
        }
      } else if (
        (e.key === "Home" || e.key === "End") &&
        !mod &&
        !e.altKey &&
        active?.doc &&
        !active.editMode &&
        !editable &&
        (active.doc.initial.kind === "markdown" || active.doc.initial.kind === "docx")
      ) {
        const scroller = scrollRefs.current[active.id];
        if (scroller) {
          e.preventDefault();
          scroller.scrollTo({
            top: e.key === "Home" ? 0 : scroller.scrollHeight,
            behavior: "smooth",
          });
        }
      } else if (
        e.key === " " &&
        !mod &&
        !e.altKey &&
        active?.doc &&
        !active.editMode &&
        !editable &&
        !(e.target instanceof HTMLButtonElement) &&
        !(e.target instanceof HTMLAnchorElement)
      ) {
        // Quick Look-style Space bar navigation.
        const kind = active.doc.initial.kind;
        if (kind === "pptx") {
          e.preventDefault();
          const handle = pptxRefs.current[active.id];
          if (e.shiftKey) handle?.prevSlide();
          else handle?.nextSlide();
        } else if (kind === "pdf") {
          e.preventDefault();
          pdfRefs.current[active.id]?.scrollPage(e.shiftKey ? -1 : 1);
        } else if (kind === "markdown" || kind === "docx") {
          e.preventDefault();
          const scroller = scrollRefs.current[active.id];
          if (scroller) {
            const delta = Math.max(240, scroller.clientHeight * 0.85) * (e.shiftKey ? -1 : 1);
            scroller.scrollBy({ top: delta, behavior: "smooth" });
          }
        } else if (kind === "image") {
          e.preventDefault();
          imageRefs.current[active.id]?.toggleFitActual();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    pendingCloseTabId,
    shortcutsOpen,
    globalSearchOpen,
    exportModalOpen,
    dismissFind,
    setActiveTabId,
    toggleFocusMode,
  ]);

  const headings = activeDoc?.metadata.headings ?? [];
  const sheets = activeDoc?.metadata.sheets ?? [];
  const canExportHtml =
    activeDoc?.initial.kind === "markdown" || activeDoc?.initial.kind === "docx";
  const showMatchControls =
    showSearch &&
    effectiveActiveTab.searchQuery.trim().length > 0 &&
    (activeDoc?.initial.kind === "markdown" ||
      activeDoc?.initial.kind === "docx" ||
      activeDoc?.initial.kind === "pdf" ||
      activeDoc?.initial.kind === "pptx" ||
      activeDoc?.initial.kind === "tabular");

  const featuredSamples = useMemo(
    () => (showAllSamples ? sampleFiles : pickFeaturedSamples(sampleFiles)),
    [sampleFiles, showAllSamples]
  );

  const pendingCloseTab = pendingCloseTabId
    ? tabs.find((t) => t.id === pendingCloseTabId) ?? null
    : null;

  const jumpMeta = (() => {
    const kind = activeDoc?.initial.kind;
    if (kind === "pdf") {
      return {
        label: "Jump to Page",
        placeholder: "Page #",
        maxValue: pdfRefs.current[currentTabId]?.getPageCount() || undefined,
      };
    }
    if (kind === "pptx") {
      return {
        label: "Jump to Slide",
        placeholder: "Slide #",
        maxValue: pptxRefs.current[currentTabId]?.getSlideCount() || undefined,
      };
    }
    if (kind === "tabular") {
      return {
        label: "Jump to Row",
        placeholder: "Row #",
        maxValue: tabularRefs.current[currentTabId]?.getTotalRows() || undefined,
      };
    }
    return {
      label: "Jump to Heading",
      placeholder: "Filter headings...",
      maxValue: undefined,
    };
  })();

  const handleJumpSubmit = (n: number) => {
    const kind = activeDoc?.initial.kind;
    if (kind === "pdf") pdfRefs.current[currentTabId]?.jumpToPage(n);
    else if (kind === "pptx") pptxRefs.current[currentTabId]?.jumpToSlide(n);
    else if (kind === "tabular") tabularRefs.current[currentTabId]?.jumpToRow(n);
  };

  const handleSelectHeading = (id: string) => {
    setActiveHeadingId(id);
    if (activeDoc?.initial.kind === "json") {
      const heading = headings.find(h => h.id === id);
      if (heading) jsonRefs.current[currentTabId]?.reveal(heading.text);
      return;
    }
    const prose = proseRefs.current[currentTabId];
    const target = prose?.querySelector(`#${CSS.escape(id)}`) ?? document.getElementById(id);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Update active heading scroll spy when scrolling Markdown or DOCX prose.
  const syncActiveHeading = useCallback(
    (tabId: string) => {
      if (tabId !== activeTabIdRef.current) return;
      const tab = tabsRef.current.find((t) => t.id === tabId);
      const list = tab?.doc?.metadata.headings ?? [];
      if (list.length === 0) {
        setActiveHeadingId(null);
        return;
      }
      const scroller = scrollRefs.current[tabId];
      const prose = proseRefs.current[tabId];
      if (!scroller || !prose) return;
      const cutoff = scroller.getBoundingClientRect().top + 120;
      let current: string | null = list[0].id;
      for (const h of list) {
        const el = prose.querySelector(`#${CSS.escape(h.id)}`);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= cutoff) current = h.id;
        else break;
      }
      setActiveHeadingId(current);
    },
    []
  );

  useEffect(() => {
    if (headings.length === 0) {
      setActiveHeadingId(null);
      return;
    }
    setActiveHeadingId(headings[0].id);
    const raf = requestAnimationFrame(() => syncActiveHeading(currentTabId));
    return () => cancelAnimationFrame(raf);
  }, [currentTabId, headings, syncActiveHeading]);

  const isDocScrolled = effectiveActiveTab.scrolled;
  const showTabStrip = tabs.length > 1;
  const activeMetaSubtitle = buildDocMetaSubtitle(effectiveActiveTab);
  const activeBadge = activeDoc
    ? fileBadgeFromDocKind(activeDoc.metadata.kind, activeDoc.metadata.fileName)
    : null;
  const docKind = activeDoc?.initial.kind ?? null;
  const activeSaveStatus = effectiveActiveTab.saveStatus;
  const saveStatusText =
    activeSaveStatus === "saving"
      ? "Saving..."
      : activeSaveStatus === "unsaved"
        ? "Unsaved"
        : activeSaveStatus === "error"
          ? "Save failed"
          : activeSaveStatus === "saved" && (effectiveActiveTab.editMode || effectiveActiveTab.editVersion > 0)
            ? "Saved"
            : null;
  const showStatsBar =
    Boolean(activeDoc) &&
    !effectiveActiveTab.loading &&
    !effectiveActiveTab.error &&
    !focusMode;
  const docStatsItems = useMemo(
    () => (showStatsBar ? computeDocStats(effectiveActiveTab) : []),
    [showStatsBar, effectiveActiveTab]
  );
  const defaultSearchFolder = useMemo(
    () => parentDirPath(effectiveActiveTab.path),
    [effectiveActiveTab.path]
  );

  const dismissOverlaySidebar = () => {
    if (isCompactViewport) setSidebarOpen(false);
  };

  const paletteItems = useMemo<PaletteItem[]>(() => {
    const tabItems: PaletteItem[] = tabs.map((tab) => {
      const title = tabDisplayTitle(tab);
      const badge = tabBadgeKind(tab);
      const hint = tab.path ? splitDisplayPath(tab.path).dir : "Welcome tab";
      return {
        id: `tab:${tab.id}`,
        group: "Open Tabs",
        category: "Files",
        label: title,
        hint,
        keywords: tab.path ?? "welcome home new tab",
        active: tab.id === currentTabId,
        icon:
          badge === "HOME" ? (
            <HomeTabIcon />
          ) : (
            <FileKindIcon kind={badge} />
          ),
        onSelect: () => {
          if (tab.id === splitTabIdRef.current) {
            setActivePane("secondary");
          } else {
            setActiveTabId(tab.id);
            setActivePane("primary");
          }
        },
      };
    });

    const openPaths = new Set(tabs.map((t) => t.path).filter(Boolean));
    const recentItems: PaletteItem[] = recentFiles.map((filePath) => {
      const { name, dir } = splitDisplayPath(filePath);
      return {
        id: `recent:${filePath}`,
        group: "Recent Files",
        category: "Files",
        label: name,
        hint: dir,
        keywords: filePath,
        active: openPaths.has(filePath),
        icon: <FileKindIcon kind={fileBadgeFromPath(filePath)} />,
        onSelect: () => {
          void loadPath(filePath);
        },
      };
    });

    if (paletteMode === "switcher") {
      const sampleItems: PaletteItem[] = sampleFiles.map((sample) => ({
        id: `sample:${sample.path}`,
        group: "Sample Files",
        category: "Files",
        label: sample.name,
        hint: formatBytes(sample.sizeBytes),
        keywords: `${sample.kind} ${sample.name} sample`,
        active: openPaths.has(sample.path),
        icon: <FileKindIcon kind={fileBadgeFromDocKind(sample.kind, sample.name)} />,
        onSelect: () => {
          void loadPath(sample.path);
        },
      }));
      return [...tabItems, ...recentItems, ...sampleItems];
    }

    const actions: PaletteItem[] = [
      {
        id: "act:open-file",
        group: "Actions",
        category: "Actions",
        label: "Open File...",
        keywords: "browse disk pick document",
        shortcut: ["Cmd", "O"],
        icon: <FolderOpenIcon />,
        onSelect: () => void pickFile(),
      },
      {
        id: "act:new-tab",
        group: "Actions",
        category: "Actions",
        label: "New Welcome Tab",
        keywords: "create tab home",
        shortcut: ["Cmd", "T"],
        icon: <PlusIcon />,
        onSelect: () => openWelcomeTab(),
      },
      {
        id: "act:toggle-split",
        group: "Actions",
        category: "View",
        label: isSplitActive ? "Close Split View" : "Toggle Split View",
        keywords: "side by side dual compare pane",
        shortcut: ["Cmd", "\\"],
        icon: <SplitViewIcon />,
        onSelect: () => {
          setCanvasMode(false);
          toggleSplitView();
        },
      },
      {
        id: "act:toggle-canvas",
        group: "Actions",
        category: "View",
        label: canvasMode ? "Exit Workspace Canvas" : "Workspace Canvas",
        keywords: "canvas grid cards spatial overview board map",
        shortcut: ["Cmd", "Shift", "G"],
        icon: <CanvasGridIcon />,
        onSelect: () => setCanvasMode((v) => !v),
      },
      {
        id: "act:toggle-focus",
        group: "Actions",
        category: "View",
        label: focusMode ? "Exit Focus Mode" : "Toggle Focus / Zen Mode",
        keywords: "zen distraction free hide chrome fullscreen",
        shortcut: ["Cmd", "Opt", "F"],
        icon: <FocusModeIcon />,
        onSelect: () => toggleFocusMode(),
      },
      {
        id: "act:toggle-edit",
        group: "Actions",
        category: "Actions",
        label: effectiveActiveTab.editMode ? "Exit Edit Mode" : "Toggle Edit Mode",
        keywords: "write read done editor",
        shortcut: ["Cmd", "E"],
        icon: <EditIcon />,
        onSelect: () => toggleEdit(),
      },
      {
        id: "act:toggle-sidebar",
        group: "Actions",
        category: "View",
        label: sidebarOpen ? "Hide Sidebar" : "Show Sidebar",
        keywords: "outline navigation recents panel",
        shortcut: ["Cmd", "Ctrl", "S"],
        icon: <SidebarIcon />,
        onSelect: () => runAction("toggle-sidebar"),
      },
      {
        id: "act:toggle-appearance",
        group: "Actions",
        category: "View",
        label: `Toggle Appearance (${themeModeLabel(themeSettings.themeMode)})`,
        keywords: "theme light dark system mode",
        shortcut: ["Cmd", "Shift", "D"],
        icon: <ThemeModeIcon mode={themeSettings.themeMode} />,
        onSelect: () => cycleTheme(),
      },
      {
        id: "act:find",
        group: "Actions",
        category: "Actions",
        label: "Find in Document",
        keywords: "search text highlight",
        shortcut: ["Cmd", "F"],
        icon: <SearchIcon />,
        onSelect: () => showFind(),
      },
      {
        id: "act:global-search",
        group: "Actions",
        category: "Tools",
        label: "Search Across Files",
        keywords: "global search multi file folder open tabs find",
        shortcut: ["Cmd", "Shift", "F"],
        icon: <SearchIcon />,
        onSelect: () => runAction("global-search"),
      },
      {
        id: "act:export",
        group: "Actions",
        category: "Export",
        label: "Export Document...",
        keywords: "export convert markdown txt csv json html pdf",
        shortcut: ["Cmd", "Shift", "E"],
        icon: <ExportIcon />,
        onSelect: () => runAction("export"),
      },
      {
        id: "act:zoom-in",
        group: "Actions",
        category: "View",
        label: "Zoom In",
        keywords: "scale larger",
        shortcut: ["Cmd", "+"],
        icon: <ZoomInIcon />,
        onSelect: () => handleZoom("in"),
      },
      {
        id: "act:zoom-out",
        group: "Actions",
        category: "View",
        label: "Zoom Out",
        keywords: "scale smaller",
        shortcut: ["Cmd", "-"],
        icon: <ZoomOutIcon />,
        onSelect: () => handleZoom("out"),
      },
      {
        id: "act:zoom-reset",
        group: "Actions",
        category: "View",
        label: "Reset Zoom",
        keywords: "actual size 100%",
        shortcut: ["Cmd", "0"],
        icon: <ZoomResetIcon />,
        onSelect: () => handleZoom("reset"),
      },
      {
        id: "act:document-tools",
        group: "Actions",
        category: "Tools",
        label: "Document Tools...",
        keywords: "tools pdf merge split watermark sign compress convert pandoc json csv image",
        shortcut: ["Cmd", "Shift", "T"],
        icon: <ToolsIcon />,
        onSelect: () => {
          setSettingsOpen(false);
          setAiOpen(false);
          setToolsInitialId(null);
          setToolsOpen(true);
        },
      },
      ...DOCUMENT_TOOLS.map((tool): PaletteItem => ({
        id: `tool:${tool.id}`,
        group: "Document Tools",
        category: "Tools",
        label: tool.name,
        hint: tool.category,
        keywords: `${tool.category} ${tool.description} ${tool.keywords}`,
        icon: <ToolsIcon />,
        onSelect: () => {
          setSettingsOpen(false);
          setAiOpen(false);
          setToolsInitialId(tool.id);
          setToolsOpen(true);
        },
      })),
      {
        id: "act:settings",
        group: "Actions",
        category: "Tools",
        label: "Settings",
        keywords: "preferences theme autosave guides font",
        shortcut: ["Cmd", ","],
        icon: <SettingsIcon />,
        onSelect: () => {
          setAiOpen(false);
          setToolsOpen(false);
          setSettingsOpen(true);
        },
      },
      {
        id: "act:shortcuts",
        group: "Actions",
        category: "Tools",
        label: "Keyboard Shortcuts",
        keywords: "help keys hotkeys",
        shortcut: ["Cmd", "/"],
        icon: <KeyboardIcon />,
        onSelect: () => setShortcutsOpen(true),
      },
      {
        id: "act:connect-ai",
        group: "Actions",
        category: "Tools",
        label: "Connect to AI (MCP, CLI & Skills)...",
        keywords: "mcp claude codex cursor vscode windsurf zed chatgpt cli skill plugin",
        icon: <PlugIcon />,
        onSelect: () => {
          setSettingsOpen(false);
          setAiOpen(false);
          setToolsOpen(false);
          setConnectAiGroupScope(null);
          setConnectAiScopeMode(activeDoc && effectiveActiveTab.path ? "file" : "all");
          setConnectAiOpen(true);
        },
      },
      {
        id: "act:about",
        group: "Actions",
        category: "Tools",
        label: "About Folio & Acknowledgements",
        keywords: "version license privacy legal credits copyright",
        icon: <InfoIcon />,
        onSelect: () => {
          setAboutTab("overview");
          setAboutOpen(true);
        },
      },
      {
        id: "act:document-chat",
        group: "Actions",
        category: "Tools",
        label: "Chat with Documents...",
        keywords: "pdf search index summarize prompt ollama openai",
        shortcut: ["Cmd", "Shift", "J"],
        icon: <ChatIcon />,
        onSelect: toggleChat,
      },
      {
        id: "act:print",
        group: "Actions",
        category: "Export",
        label: "Print / Save as PDF...",
        keywords: "export pdf print",
        shortcut: ["Cmd", "Shift", "P"],
        icon: <PrinterIcon />,
        onSelect: () => {
          if (activeDoc) void Promise.resolve(window.print()).catch((err) => setBannerError(formatError(err)));
        },
      },
    ];

    if (docKind === "markdown" || docKind === "docx") {
      actions.push({
        id: "act:copy-styled-html",
        group: "Actions",
        category: "Export",
        label: "Copy Styled HTML",
        keywords: "copy html inline styles clipboard mail notion substack",
        icon: <FileTextIcon />,
        onSelect: () => handleCopyStyledHtml(),
      });
    }

    if (docKind === "markdown" || docKind === "docx" || docKind === "pptx") {
      actions.push({
        id: "act:export-html",
        group: "Actions",
        category: "Export",
        label: "Export Styled HTML...",
        keywords: "save html standalone webpage export",
        icon: <ExportIcon />,
        onSelect: () => runAction("export-html"),
      });
    }

    if (docKind === "pdf" || docKind === "pptx") {
      actions.push({
        id: "act:toggle-thumbs",
        group: "Actions",
        category: "View",
        label: docKind === "pdf" ? "Toggle PDF Thumbnails" : "Toggle Slide Thumbnails",
        keywords: "pages slides sidebar thumbnails",
        icon: <SidebarIcon />,
        onSelect: () => toggleFormatSidebar(),
      });
    }

    if (docKind === "pdf") {
      actions.push({
        id: "act:esign-pdf",
        group: "Actions",
        category: "Tools",
        label: "E-Sign PDF...",
        keywords: "fill sign signature initials audit trail keychain request",
        icon: <SignatureIcon />,
        onSelect: () => setEsignOpen(true),
      });
    }

    actions.push({
      id: "act:about-folio",
      group: "Actions",
      category: "Tools",
      label: "About Folio",
      keywords: "version info license",
      icon: <InfoIcon />,
      onSelect: () => setAboutOpen(true),
    });

    return [...actions, ...tabItems, ...recentItems];
  }, [
    tabs,
    currentTabId,
    recentFiles,
    sampleFiles,
    paletteMode,
    isSplitActive,
    focusMode,
    effectiveActiveTab.editMode,
    sidebarOpen,
    themeSettings.themeMode,
    activeDoc,
    docKind,
    setActiveTabId,
    loadPath,
    pickFile,
    openWelcomeTab,
    toggleSplitView,
    toggleFocusMode,
    cycleTheme,
    handleCopyStyledHtml,
    handleZoom,
    toggleFormatSidebar,
    toggleChat,
  ]);

  const effectiveSidebarOpen = sidebarOpen && !focusMode;

  useEffect(() => {
    setOutlineFilter("");
    setOutlineFilterOpen(false);
    setSidebarListFilter("");
  }, [currentTabId, activeDoc?.metadata.docId]);

  const filteredHeadings = useMemo(() => {
    const q = outlineFilter.trim().toLowerCase();
    if (!q) return headings;
    return headings.filter((h) => h.text.toLowerCase().includes(q));
  }, [headings, outlineFilter]);

  const orderedSheets = useMemo(() => {
    const order = effectiveActiveTab.sheetOrder;
    if (!order || order.length === 0) return sheets;
    const byIdx = new Map(sheets.map((s) => [s.index, s]));
    const result: typeof sheets = [];
    for (const idx of order) {
      const sheet = byIdx.get(idx);
      if (sheet) {
        result.push(sheet);
        byIdx.delete(idx);
      }
    }
    for (const remaining of byIdx.values()) {
      result.push(remaining);
    }
    return result;
  }, [sheets, effectiveActiveTab.sheetOrder]);

  const filteredSheets = useMemo(() => {
    const q = sidebarListFilter.trim().toLowerCase();
    if (!q) return orderedSheets;
    return orderedSheets.filter((s) => s.name.toLowerCase().includes(q));
  }, [orderedSheets, sidebarListFilter]);

  const clearHoverCard = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoverCard(null);
  }, []);

  const scheduleHoverCard = useCallback(
    (payload: Omit<HoverCardPayload, "anchorRect">, el: HTMLElement) => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
      const rect = el.getBoundingClientRect();
      hoverTimerRef.current = window.setTimeout(() => {
        hoverTimerRef.current = null;
        setHoverCard({
          ...payload,
          anchorRect: {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          },
        });
      }, 320);
    },
    []
  );

  useEffect(() => {
    saveWorkspaceGroups(workspaceGroups);
  }, [workspaceGroups]);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  const canvasCardItems = useMemo<CanvasCardItem[]>(() => {
    return tabs.map((tab) => {
      const doc = tab.doc;
      const stats = doc ? computeDocStats(tab) : [];
      const sizeLabel = doc ? formatBytes(doc.metadata.sizeBytes) : "Tab";
      const summaryStats = doc ? stats.slice(0, -1) : ["Welcome"];
      const imageUrl =
        doc?.initial.kind === "image" ? doc.initial.streamUrl : undefined;
      const grp = getPrimaryGroupForFile(workspaceGroups, tab.path);
      return {
        tabId: tab.id,
        storageKey: tab.path ?? tab.id,
        title: tabDisplayTitle(tab),
        path: tab.path,
        badge: tabBadgeKind(tab),
        sizeLabel,
        summaryStats,
        excerptLines: buildCardExcerpt(tab),
        imageUrl,
        isDirty: tab.isDirty,
        isActive: tab.id === currentTabId,
        isSecondary: isSplitActive && tab.id === effectiveSplitTab?.id,
        isWelcome: !doc && !tab.loading && !tab.error,
        groupId: grp?.id ?? null,
        groupName: grp?.name ?? null,
        groupColor: grp?.color ?? null,
        pinned: isFilePinned(workspaceGroups, tab.path),
        tags: getFileTags(workspaceGroups, tab.path),
      };
    });
  }, [tabs, currentTabId, isSplitActive, effectiveSplitTab?.id, workspaceGroups]);

  const filteredPdfPages = useMemo(() => {
    const count = effectiveActiveTab.pdfMeta?.pageCount ?? 0;
    const all = Array.from({ length: count }, (_, i) => i + 1);
    const q = sidebarListFilter.trim().toLowerCase();
    if (!q) return all;
    return all.filter((p) => String(p).includes(q) || `page ${p}`.includes(q));
  }, [effectiveActiveTab.pdfMeta?.pageCount, sidebarListFilter]);

  const filteredPptxSlides = useMemo(() => {
    const titles = effectiveActiveTab.pptxMeta?.titles ?? [];
    const items = titles.map((title, idx) => ({ idx, title }));
    const q = sidebarListFilter.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        String(item.idx + 1).includes(q) ||
        `slide ${item.idx + 1}`.includes(q) ||
        item.title.toLowerCase().includes(q)
    );
  }, [effectiveActiveTab.pptxMeta?.titles, sidebarListFilter]);

  const visibleOpenFiles = useMemo(() => {
    const q = recentFilter.trim().toLowerCase();
    const list = tabs
      .filter((t) => Boolean(t.doc || t.path))
      .map((t) => {
        const badge = tabBadgeKind(t);
        const name = tabDisplayTitle(t);
        const tags = getFileTags(workspaceGroups, t.path);
        return {
          tabId: t.id,
          path: t.path,
          name,
          badge,
          sizeBytes: t.doc?.metadata.sizeBytes,
          isDirty: t.isDirty,
          pinned: isFilePinned(workspaceGroups, t.path),
          tags,
          excerpt: buildCardExcerpt(t).slice(0, 2).join(" "),
        };
      })
      .filter((item) => {
        if (!matchesFormatFilter(item.badge, sidebarFormatFilter)) return false;
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          (item.path ?? "").toLowerCase().includes(q) ||
          item.badge.toLowerCase().includes(q) ||
          item.tags.some((tg) => tg.includes(q))
        );
      });
    return sortWithPinnedFirst(list, workspaceGroups.pinnedPaths);
  }, [tabs, workspaceGroups, sidebarFormatFilter, recentFilter]);

  const batchExportOpenFiles = useMemo(
    () =>
      tabs
        .filter((t): t is FolioTab & { path: string } => Boolean(t.path))
        .map((t) => ({
          path: t.path,
          name: tabDisplayTitle(t),
          badge: tabBadgeKind(t),
        })),
    [tabs]
  );

  const visibleRecentFiles = useMemo(() => {
    const q = recentFilter.trim().toLowerCase();
    const list = recentFiles
      .map((filePath, idx) => {
        const { name, dir } = splitDisplayPath(filePath);
        const meta = recentMeta[filePath];
        const badge = meta?.kind
          ? fileBadgeFromDocKind(meta.kind, name)
          : fileBadgeFromPath(filePath);
        const tags = getFileTags(workspaceGroups, filePath);
        return {
          path: filePath,
          name,
          dir,
          badge,
          openedAt: meta?.openedAt ?? (recentFiles.length - idx),
          sizeBytes: meta?.sizeBytes,
          pinned: isFilePinned(workspaceGroups, filePath),
          tags,
          idx,
        };
      })
      .filter((item) => {
        if (!matchesFormatFilter(item.badge, sidebarFormatFilter)) return false;
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          item.dir.toLowerCase().includes(q) ||
          item.badge.toLowerCase().includes(q) ||
          item.tags.some((tg) => tg.includes(q))
        );
      });

    list.sort((a, b) => {
      if (recentSort === "name") return a.name.localeCompare(b.name);
      if (recentSort === "type") return a.badge.localeCompare(b.badge) || a.name.localeCompare(b.name);
      if (recentSort === "size") {
        if (a.sizeBytes === undefined && b.sizeBytes === undefined) return a.idx - b.idx;
        if (a.sizeBytes === undefined) return 1;
        if (b.sizeBytes === undefined) return -1;
        return b.sizeBytes - a.sizeBytes || a.name.localeCompare(b.name);
      }
      return b.openedAt - a.openedAt || a.idx - b.idx;
    });

    return sortWithPinnedFirst(list, workspaceGroups.pinnedPaths);
  }, [recentFiles, recentMeta, recentFilter, recentSort, sidebarFormatFilter, workspaceGroups]);

  const activeTabPath = effectiveActiveTab.path;
  const activeTabDocKind = activeDoc?.initial.kind ?? null;

  // Load sidecar annotations from localStorage for non-PDF files when opened.
  useEffect(() => {
    if (!activeTabPath || activeTabDocKind === "pdf" || !activeTabDocKind) return;
    const loaded = loadSidecarAnnotations(activeTabPath);
    setAnnotationsByTab((prev) => {
      if (prev[currentTabId] !== undefined) return prev;
      return { ...prev, [currentTabId]: loaded };
    });
  }, [currentTabId, activeTabPath, activeTabDocKind]);

  const pinnedClusterItems = useMemo<PinClusterItem[]>(() => {
    return workspaceGroups.pinnedPaths.map((p) => {
      const { name } = splitDisplayPath(p);
      const badge = fileBadgeFromPath(p);
      return {
        id: p,
        label: name,
        shortLabel: badge.slice(0, 1),
        meta: badge,
      };
    });
  }, [workspaceGroups.pinnedPaths]);

  const activeAnnotations = annotationsByTab[currentTabId] ?? [];
  const filteredAnnotations = useMemo(
    () => filterAnnotations(activeAnnotations, annotationFilter),
    [activeAnnotations, annotationFilter]
  );

  const handleAddAnnotation = useCallback(
    (ann: FolioAnnotation) => {
      if (activeTabDocKind === "pdf") {
        pdfRefs.current[currentTabId]?.addAnnotation(ann);
        return;
      }
      setAnnotationsByTab((prev) => {
        const nextList = appendAnnotation(prev[currentTabId] ?? [], ann);
        if (activeTabPath) saveSidecarAnnotations(activeTabPath, nextList);
        return { ...prev, [currentTabId]: nextList };
      });
    },
    [activeTabDocKind, activeTabPath, currentTabId]
  );

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      if (activeTabDocKind === "pdf") {
        pdfRefs.current[currentTabId]?.removeAnnotation(id);
        return;
      }
      setAnnotationsByTab((prev) => {
        const nextList = filterOutAnnotation(prev[currentTabId] ?? [], id);
        if (activeTabPath) saveSidecarAnnotations(activeTabPath, nextList);
        return { ...prev, [currentTabId]: nextList };
      });
    },
    [activeTabDocKind, activeTabPath, currentTabId]
  );

  const handleJumpToAnnotation = useCallback(
    (ann: FolioAnnotation) => {
      if (activeTabDocKind === "pdf") {
        pdfRefs.current[currentTabId]?.jumpToPage(ann.page);
      } else if (ann.anchorId) {
        const container = scrollRefs.current[currentTabId];
        const target = container?.querySelector<HTMLElement>(`#${CSS.escape(ann.anchorId)}`);
        target?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
      dismissOverlaySidebar();
    },
    [activeTabDocKind, currentTabId, dismissOverlaySidebar]
  );

  const handleExportAnnotations = useCallback(
    async (format: "json" | "md") => {
      if (!activeDoc || activeAnnotations.length === 0) {
        setToast("No annotations to export.");
        return;
      }
      const stem = activeDoc.metadata.fileName.replace(/\.[^.]+$/, "") || "annotations";
      const ext = format === "json" ? "folio-notes.json" : "annotations.md";
      const savePath = await promptSaveAs({
        defaultPath: `${stem}.${ext}`,
        filterName: format === "json" ? "Folio Annotations" : "Markdown Summary",
        extensions: format === "json" ? ["json"] : ["md"],
      });
      if (!savePath) return;
      const content =
        format === "json"
          ? serializeAnnotationsJson(activeDoc.metadata.fileName, activeAnnotations, activeTabPath)
          : formatAnnotationsMarkdown(activeDoc.metadata.fileName, activeAnnotations);
      await writeBinaryFile(savePath, uint8ToBase64(new TextEncoder().encode(content)), false);
      setToast(`Exported ${activeAnnotations.length} annotation(s).`);
    },
    [activeDoc, activeAnnotations, activeTabPath]
  );

  const handleImportAnnotationsFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      try {
        const raw = await file.text();
        const imported = parseAnnotationsJson(raw);
        if (activeTabDocKind === "pdf") {
          for (const ann of imported) pdfRefs.current[currentTabId]?.addAnnotation(ann);
        } else {
          setAnnotationsByTab((prev) => {
            const merged = [...(prev[currentTabId] ?? []), ...imported];
            if (activeTabPath) saveSidecarAnnotations(activeTabPath, merged);
            return { ...prev, [currentTabId]: merged };
          });
        }
        setToast(`Imported ${imported.length} annotation(s).`);
      } catch (err) {
        setBannerError(formatError(err));
      }
    },
    [activeTabDocKind, activeTabPath, currentTabId]
  );

  const readActiveDocTextForAi = useCallback(async (): Promise<string> => {
    if (!activeDoc) return "";
    if (activeDoc.initial.kind === "markdown") return activeDoc.initial.rawMarkdown;
    if (activeDoc.initial.kind === "json") return activeDoc.initial.raw;
    if (activeDoc.initial.kind === "pdf") {
      const pages = await pdfRefs.current[currentTabId]?.readPageTexts(new AbortController().signal);
      if (pages?.length) return pages.map((p, i) => `## Page ${i + 1}\n\n${p}`).join("\n\n");
    }
    if (activeDoc.initial.kind === "pptx") {
      const slides = pptxRefs.current[currentTabId]?.readSlideTexts() ?? [];
      if (slides.length) return slides.map((s, i) => `## Slide ${i + 1}\n\n${s}`).join("\n\n");
    }
    const proseText = proseRefs.current[currentTabId]?.innerText?.trim();
    if (proseText) return proseText;
    return getContextText();
  }, [activeDoc, currentTabId, getContextText]);

  const openChatWithPrompt = useCallback((prompt: string) => {
    setSettingsOpen(false);
    setToolsOpen(false);
    setMoreMenuOpen(false);
    setAiPrefillPrompt(prompt);
    setAiOpen(true);
  }, []);

  const handleSelectionHighlight = useCallback(
    (snap: SelectionSnapshot) => {
      handleAddAnnotation({
        id: createAnnotationId("hl"),
        type: "highlight",
        page: snap.pageNum ?? 1,
        color: "#D2FC59",
        rect: snap.normalizedRect ?? { x: 0.05, y: 0.1, width: 0.3, height: 0.04 },
        text: snap.text,
        anchorId: activeHeadingId ?? undefined,
        createdAt: new Date().toISOString(),
      });
    },
    [handleAddAnnotation, activeHeadingId]
  );

  const handleSelectionComment = useCallback(
    (snap: SelectionSnapshot, comment: string) => {
      handleAddAnnotation({
        id: createAnnotationId("note"),
        type: "note",
        page: snap.pageNum ?? 1,
        color: "#3760F9",
        rect: snap.normalizedRect ?? { x: 0.05, y: 0.1, width: 0.04, height: 0.04 },
        text: snap.text,
        comment,
        anchorId: activeHeadingId ?? undefined,
        createdAt: new Date().toISOString(),
      });
    },
    [handleAddAnnotation, activeHeadingId]
  );

  return (
    <div
      className={`window-frame ${effectiveSidebarOpen && !isCompactViewport ? "" : "sidebar-collapsed"} ${showTabStrip && !focusMode ? "has-tab-strip" : ""} ${isDragging ? "is-dragging" : ""} ${canvasMode ? "is-canvas-mode" : ""} ${focusMode ? "is-focus-mode" : ""} ${themeSettings.compactToolbar ? "is-compact-toolbar" : ""} ${themeSettings.readingGuides ? "has-reading-guides" : ""} ${isCompactViewport ? "is-compact-viewport" : ""} ${isFullscreen ? "is-fullscreen" : ""}`}
      onDragEnter={handleHtmlDragEnter}
      onDragOver={handleHtmlDragOver}
      onDragLeave={handleHtmlDragLeave}
      onDrop={handleHtmlDrop}
    >
      <SplitSidebar
        open={effectiveSidebarOpen}
        overlay={isCompactViewport}
        onDismiss={() => setSidebarOpen(false)}
      >
        <div className="sidebar-group sidebar-files-group">
          <div className="sidebar-section-label">
            <span>Workspace</span>
          </div>
          <div className="sidebar-files-actions">
            <button
              type="button"
              className="sidebar-open-action"
              onClick={() => {
                void pickFile();
                dismissOverlaySidebar();
              }}
              title="Open File (Cmd+O)"
            >
              <FolderOpenIcon />
              <span>Open...</span>
              <span className="sidebar-shortcut-hint">Cmd+O</span>
            </button>
          </div>
          {pinnedClusterItems.length > 0 && (
            <div className="sidebar-pinned-row">
              <PinCluster
                items={pinnedClusterItems}
                label="Pinned"
                compact
                onSelect={(item) => {
                  clearHoverCard();
                  void loadPath(item.id);
                  dismissOverlaySidebar();
                }}
              />
            </div>
          )}
          <div className="sidebar-format-filter-bar" role="group" aria-label="Filter files by format">
            {FORMAT_FILTER_CHIPS.map((chip) => {
              const active = sidebarFormatFilter === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  aria-pressed={active}
                  className={`format-filter-chip ${active ? "is-active" : ""}`}
                  onClick={() =>
                    setSidebarFormatFilter((cur) => (cur === chip && chip !== "All" ? "All" : chip))
                  }
                >
                  {chip}
                </button>
              );
            })}
          </div>
        </div>

        <div className="sidebar-group sidebar-groups-section">
          <div className="sidebar-section-label-row">
            <button
              type="button"
              className="sidebar-section-toggle"
              aria-expanded={groupsSectionExpanded}
              onClick={() => setGroupsSectionExpanded((v) => !v)}
            >
              <span className="sidebar-disclosure-icon">
                {groupsSectionExpanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
              </span>
              <span>Groups</span>
              {workspaceGroups.groups.length > 0 && (
                <span className="sidebar-section-count">{workspaceGroups.groups.length}</span>
              )}
            </button>
            <button
              type="button"
              className="sidebar-mini-icon-btn"
              aria-label="New Group"
              title="Create new group"
              onClick={() => {
                setGroupsSectionExpanded(true);
                setCreatingGroup(true);
                setNewGroupName("");
              }}
            >
              <FolderPlusIcon />
            </button>
          </div>

          {groupsSectionExpanded && (
            <div className="sidebar-groups-body">
              {creatingGroup && (
                <form
                  className="sidebar-group-create-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const res = createGroup(workspaceGroups, newGroupName);
                    if (res.group) {
                      setWorkspaceGroups(res.state);
                      setToast(`Created group "${res.group.name}"`);
                    }
                    setCreatingGroup(false);
                    setNewGroupName("");
                  }}
                >
                  <input
                    type="text"
                    autoFocus
                    className="sidebar-filter-input"
                    placeholder="Group name (e.g. Q1 Launch)..."
                    value={newGroupName}
                    onChange={(e) => setNewGroupName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setCreatingGroup(false);
                        setNewGroupName("");
                      }
                    }}
                  />
                  <button type="submit" className="sidebar-mini-text-btn" disabled={!newGroupName.trim()}>
                    Add
                  </button>
                </form>
              )}

              {workspaceGroups.groups.length === 0 && !creatingGroup ? (
                <p className="sidebar-hint">Create a group or drag files here to organize.</p>
              ) : (
                workspaceGroups.groups.map((grp) => {
                  const visibleGroupFiles = grp.filePaths
                    .map((p) => {
                      const { name, dir } = splitDisplayPath(p);
                      const meta = recentMeta[p];
                      const openTab = tabs.find((t) => t.path === p);
                      const badge = openTab
                        ? tabBadgeKind(openTab)
                        : meta?.kind
                          ? fileBadgeFromDocKind(meta.kind, name)
                          : fileBadgeFromPath(p);
                      const tags = getFileTags(workspaceGroups, p);
                      return {
                        path: p,
                        name,
                        dir,
                        badge,
                        sizeBytes: openTab?.doc?.metadata.sizeBytes ?? meta?.sizeBytes,
                        pinned: isFilePinned(workspaceGroups, p),
                        tags,
                      };
                    })
                    .filter((item) => {
                      if (!matchesFormatFilter(item.badge, sidebarFormatFilter)) return false;
                      const q = recentFilter.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        item.name.toLowerCase().includes(q) ||
                        item.badge.toLowerCase().includes(q) ||
                        item.tags.some((tg) => tg.includes(q))
                      );
                    });

                  const isDropOver = dragOverGroupId === grp.id;
                  return (
                    <div
                      key={grp.id}
                      className={`sidebar-group-card ${isDropOver ? "is-drop-over" : ""}`}
                      onDragOver={(e) => {
                        if (
                          e.dataTransfer.types.includes("application/x-folio-file-path") ||
                          e.dataTransfer.types.includes("text/plain")
                        ) {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          if (dragOverGroupId !== grp.id) setDragOverGroupId(grp.id);
                        }
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          setDragOverGroupId((cur) => (cur === grp.id ? null : cur));
                        }
                      }}
                      onDrop={(e) => {
                        const droppedPath = e.dataTransfer.getData("application/x-folio-file-path");
                        const fromGroupId = e.dataTransfer.getData("application/x-folio-from-group") || null;
                        setDragOverGroupId(null);
                        if (!droppedPath) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setWorkspaceGroups((prev) =>
                          fromGroupId
                            ? moveFileBetweenGroups(prev, fromGroupId, grp.id, droppedPath)
                            : addFileToGroup(prev, grp.id, droppedPath)
                        );
                        setToast(`Added to "${grp.name}"`);
                      }}
                    >
                      <div className="sidebar-group-header">
                        {editingGroupId === grp.id ? (
                          <form
                            className="sidebar-group-rename-form"
                            onSubmit={(e) => {
                              e.preventDefault();
                              setWorkspaceGroups((prev) => renameGroup(prev, grp.id, editingGroupName));
                              setEditingGroupId(null);
                            }}
                          >
                            <input
                              type="text"
                              autoFocus
                              className="sidebar-filter-input"
                              value={editingGroupName}
                              onChange={(e) => setEditingGroupName(e.target.value)}
                              onBlur={() => setEditingGroupId(null)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") setEditingGroupId(null);
                              }}
                            />
                          </form>
                        ) : (
                          <button
                            type="button"
                            className="sidebar-group-toggle"
                            aria-expanded={grp.expanded}
                            onClick={() =>
                              setWorkspaceGroups((prev) => toggleGroupExpanded(prev, grp.id))
                            }
                            onDoubleClick={() => {
                              setEditingGroupId(grp.id);
                              setEditingGroupName(grp.name);
                            }}
                            title="Click to expand, double-click to rename"
                          >
                            <Folder
                              open={grp.expanded}
                              size={14}
                              color={grp.color || "#3760F9"}
                            />
                            <span className="sidebar-group-name">{grp.name}</span>
                            <span className="sidebar-section-count tabular-nums">
                              {grp.filePaths.length}
                            </span>
                          </button>
                        )}
                        <div className="sidebar-group-head-actions">
                          {effectiveActiveTab.path && !grp.filePaths.includes(effectiveActiveTab.path) && (
                            <button
                              type="button"
                              className="sidebar-mini-icon-btn"
                              title={`Add active file to "${grp.name}"`}
                              aria-label={`Add active file to ${grp.name}`}
                              onClick={() => {
                                setWorkspaceGroups((prev) =>
                                  addFileToGroup(prev, grp.id, effectiveActiveTab.path!)
                                );
                                setToast(`Added to "${grp.name}"`);
                              }}
                            >
                              <PlusIcon />
                            </button>
                          )}
                          <button
                            type="button"
                            className="sidebar-mini-icon-btn"
                            title={`Delete group "${grp.name}"`}
                            aria-label={`Delete group ${grp.name}`}
                            onClick={() => {
                              setWorkspaceGroups((prev) => deleteGroup(prev, grp.id));
                              setToast(`Deleted group "${grp.name}"`);
                            }}
                          >
                            <TrashIcon />
                          </button>
                        </div>
                      </div>

                      {grp.expanded && (
                        <>
                          <div className="sidebar-group-quick-bar">
                            <button
                              type="button"
                              className="sidebar-mini-text-btn"
                              disabled={grp.filePaths.length === 0}
                              onClick={() => {
                                for (const p of grp.filePaths) void loadPath(p);
                                setToast(`Opened ${grp.filePaths.length} files from "${grp.name}"`);
                              }}
                            >
                              Open All
                            </button>
                            <button
                              type="button"
                              className="sidebar-mini-text-btn"
                              disabled={grp.filePaths.length === 0}
                              onClick={() => {
                                setExportModalMode("batch");
                                setExportModalGroupId(grp.id);
                                setExportModalOpen(true);
                              }}
                            >
                              Export ZIP
                            </button>
                            <button
                              type="button"
                              className="sidebar-mini-text-btn"
                              disabled={grp.filePaths.length === 0}
                              onClick={() => {
                                setConnectAiGroupScope({ name: grp.name, paths: [...grp.filePaths] });
                                setConnectAiScopeMode("group");
                                setSettingsOpen(false);
                                setToolsOpen(false);
                                setFileInfoOpen(false);
                                setAiOpen(false);
                                setConnectAiOpen(true);
                              }}
                            >
                              Connect AI
                            </button>
                          </div>

                          {visibleGroupFiles.length === 0 ? (
                            <p className="sidebar-group-empty">
                              {grp.filePaths.length === 0
                                ? "Drop files here or click +."
                                : "No files match filter."}
                            </p>
                          ) : (
                            <div className="sidebar-group-files">
                              {visibleGroupFiles.map((item) => {
                                const isOpenHere = effectiveActiveTab.path === item.path;
                                return (
                                  <div
                                    key={item.path}
                                    className={`sidebar-file-row ${isOpenHere ? "is-active" : ""}`}
                                    draggable
                                    onDragStart={(e) => {
                                      e.dataTransfer.setData("application/x-folio-file-path", item.path);
                                      e.dataTransfer.setData("application/x-folio-from-group", grp.id);
                                      e.dataTransfer.effectAllowed = "move";
                                    }}
                                    onMouseEnter={(e) =>
                                      scheduleHoverCard(
                                        {
                                          badge: item.badge,
                                          name: item.name,
                                          path: item.path,
                                          sizeBytes: item.sizeBytes,
                                          pinned: item.pinned,
                                          tags: item.tags,
                                        },
                                        e.currentTarget
                                      )
                                    }
                                    onMouseLeave={clearHoverCard}
                                  >
                                    <button
                                      type="button"
                                      className={`sidebar-item ${isOpenHere ? "active" : ""}`}
                                      onClick={() => {
                                        clearHoverCard();
                                        void loadPath(item.path);
                                        dismissOverlaySidebar();
                                      }}
                                    >
                                      <FileKindIcon kind={item.badge} />
                                      <span className="sidebar-item-label">{item.name}</span>
                                      {item.pinned && (
                                        <span className="sidebar-pin-dot" title="Pinned">
                                          <PinIcon filled />
                                        </span>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      className="sidebar-row-action"
                                      aria-label={`Remove ${item.name} from ${grp.name}`}
                                      title="Remove from group"
                                      onClick={() =>
                                        setWorkspaceGroups((prev) =>
                                          removeFileFromGroup(prev, grp.id, item.path)
                                        )
                                      }
                                    >
                                      <CloseIcon />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        <div className="sidebar-group sidebar-open-files-group">
          <button
            type="button"
            className="sidebar-section-toggle"
            aria-expanded={openFilesExpanded}
            onClick={() => setOpenFilesExpanded((v) => !v)}
          >
            <span className="sidebar-disclosure-icon">
              {openFilesExpanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
            </span>
            <span>Open Files</span>
            {visibleOpenFiles.length > 0 && (
              <span className="sidebar-section-count tabular-nums">{visibleOpenFiles.length}</span>
            )}
          </button>
          {openFilesExpanded && (
            visibleOpenFiles.length > 0 ? (
              <div className="sidebar-recents-list">
                {visibleOpenFiles.map((item) => {
                  const isActiveItem = item.tabId === currentTabId;
                  return (
                    <div
                      key={item.tabId}
                      className={`sidebar-file-row ${isActiveItem ? "is-active" : ""}`}
                      draggable={Boolean(item.path)}
                      onDragStart={(e) => {
                        if (!item.path) return;
                        e.dataTransfer.setData("application/x-folio-file-path", item.path);
                        e.dataTransfer.effectAllowed = "copyMove";
                      }}
                      onMouseEnter={(e) =>
                        scheduleHoverCard(
                          {
                            badge: item.badge,
                            name: item.name,
                            path: item.path,
                            sizeBytes: item.sizeBytes,
                            pinned: item.pinned,
                            tags: item.tags,
                            excerpt: item.excerpt,
                          },
                          e.currentTarget
                        )
                      }
                      onMouseLeave={clearHoverCard}
                    >
                      <button
                        type="button"
                        className={`sidebar-item ${isActiveItem ? "active" : ""}`}
                        onClick={() => {
                          clearHoverCard();
                          setActiveTabId(item.tabId);
                          dismissOverlaySidebar();
                        }}
                      >
                        <FileKindIcon kind={item.badge} />
                        <span className="sidebar-item-label">{item.name}</span>
                        {item.pinned && (
                          <span className="sidebar-pin-dot" title="Pinned">
                            <PinIcon filled />
                          </span>
                        )}
                      </button>
                      {item.path && (
                        <button
                          type="button"
                          className={`sidebar-row-action ${item.pinned ? "is-pinned" : ""}`}
                          aria-label={item.pinned ? `Unpin ${item.name}` : `Pin ${item.name}`}
                          title={item.pinned ? "Unpin file" : "Pin file"}
                          onClick={() =>
                            setWorkspaceGroups((prev) => togglePinFile(prev, item.path!))
                          }
                        >
                          <PinIcon filled={item.pinned} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="sidebar-hint">
                {sidebarFormatFilter === "All"
                  ? "No open documents yet."
                  : `No open ${sidebarFormatFilter} files.`}
              </p>
            )
          )}
        </div>
        {(docKind === "json" || docKind === "markdown" || docKind === "docx") && (
          <div className="sidebar-group">
            <div className="sidebar-section-label">
              <span>Outline</span>
              <span className="sidebar-label-actions">
                {headings.length > 0 && (
                  <span className="sidebar-section-count">{headings.length}</span>
                )}
                {headings.length > 0 && headings.length <= 3 && (
                  <button
                    type="button"
                    className={`sidebar-mini-icon-btn ${outlineFilterOpen ? "is-active" : ""}`}
                    aria-label="Filter outline"
                    title="Filter headings"
                    onClick={() => setOutlineFilterOpen((v) => !v)}
                  >
                    <FilterIcon />
                  </button>
                )}
              </span>
            </div>
            {(headings.length > 3 || outlineFilterOpen) && (
              <div className="sidebar-filter-wrap">
                <SearchIcon />
                <input
                  type="text"
                  className="sidebar-filter-input"
                  aria-label="Filter outline headings"
                  placeholder={docKind === "json" ? "Filter keys..." : "Filter headings..."}
                  value={outlineFilter}
                  onChange={(e) => setOutlineFilter(e.target.value)}
                />
                {outlineFilter && (
                  <button
                    type="button"
                    className="sidebar-filter-clear"
                    aria-label="Clear outline filter"
                    onClick={() => setOutlineFilter("")}
                  >
                    <CloseIcon />
                  </button>
                )}
              </div>
            )}
            {headings.length > 0 ? (
              filteredHeadings.length > 0 ? (
                filteredHeadings.map((h) => (
                  <a
                    key={h.id}
                    className={`sidebar-item sidebar-outline-item ${activeHeadingId === h.id ? "active" : ""}`}
                    href={`#${h.id}`}
                    title={h.text}
                    style={{ paddingLeft: `${(h.level - 1) * 12 + 12}px` }}
                    onClick={(e) => {
                      e.preventDefault();
                      handleSelectHeading(h.id);
                      dismissOverlaySidebar();
                    }}
                  >
                    <span className="sidebar-item-label">{h.text || '""'}</span>
                  </a>
                ))
              ) : (
                <p className="sidebar-hint">No headings match.</p>
              )
            ) : (
              <p className="sidebar-hint">{docKind === "json" ? "No top-level keys." : "No headings in this document."}</p>
            )}
          </div>
        )}

        {docKind === "pdf" && (
          <div className="sidebar-group">
            <div className="sidebar-section-label">
              <span>Pages</span>
              {effectiveActiveTab.pdfMeta && effectiveActiveTab.pdfMeta.pageCount > 0 && (
                <span className="sidebar-section-count">
                  {effectiveActiveTab.pdfMeta.pageCount}
                </span>
              )}
            </div>
            {effectiveActiveTab.pdfMeta && effectiveActiveTab.pdfMeta.pageCount > 1 && (
              <div className="sidebar-filter-wrap">
                <SearchIcon />
                <input
                  type="text"
                  className="sidebar-filter-input"
                  aria-label="Filter PDF pages"
                  placeholder="Filter pages..."
                  value={sidebarListFilter}
                  onChange={(e) => setSidebarListFilter(e.target.value)}
                />
                {sidebarListFilter && (
                  <button
                    type="button"
                    className="sidebar-filter-clear"
                    aria-label="Clear page filter"
                    onClick={() => setSidebarListFilter("")}
                  >
                    <CloseIcon />
                  </button>
                )}
              </div>
            )}
            {effectiveActiveTab.pdfMeta && effectiveActiveTab.pdfMeta.pageCount > 0 ? (
              filteredPdfPages.length > 0 ? (
                <div className="sidebar-page-list" role="listbox" aria-label="PDF pages">
                  {filteredPdfPages.map((p) => {
                    const isCurrent = p === effectiveActiveTab.pdfMeta?.pageNum;
                    const isDropAbove =
                      sidebarDragState?.kind === "pdf" &&
                      sidebarDragState.overId === p &&
                      sidebarDragState.side === "above";
                    const isDropBelow =
                      sidebarDragState?.kind === "pdf" &&
                      sidebarDragState.overId === p &&
                      sidebarDragState.side === "below";
                    return (
                      <button
                        key={p}
                        type="button"
                        role="option"
                        draggable={!sidebarListFilter.trim()}
                        aria-selected={isCurrent}
                        className={`sidebar-item sidebar-reorderable ${isCurrent ? "active" : ""} ${isDropAbove ? "drop-above" : ""} ${isDropBelow ? "drop-below" : ""}`}
                        onClick={() => {
                          pdfRefs.current[currentTabId]?.jumpToPage(p);
                          dismissOverlaySidebar();
                        }}
                        onDragStart={(e) => {
                          e.stopPropagation();
                          e.dataTransfer.setData("application/x-folio-pdf-page", String(p));
                          e.dataTransfer.effectAllowed = "move";
                          setSidebarDragState({ kind: "pdf", fromId: p, overId: p, side: "below" });
                        }}
                        onDragOver={(e) => {
                          if (!sidebarDragState || sidebarDragState.kind !== "pdf") return;
                          e.preventDefault();
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const side = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
                          if (sidebarDragState.overId !== p || sidebarDragState.side !== side) {
                            setSidebarDragState({ ...sidebarDragState, overId: p, side });
                          }
                        }}
                        onDrop={(e) => {
                          if (!sidebarDragState || sidebarDragState.kind !== "pdf") return;
                          e.preventDefault();
                          e.stopPropagation();
                          const fromPage = sidebarDragState.fromId;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const side = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
                          setSidebarDragState(null);
                          if (fromPage === p) return;
                          let targetPage = side === "above" ? p : p + 1;
                          if (fromPage < targetPage) targetPage -= 1;
                          if (targetPage !== fromPage) {
                            void pdfRefs.current[currentTabId]?.reorderPage(fromPage, targetPage);
                          }
                        }}
                        onDragEnd={() => setSidebarDragState(null)}
                      >
                        <span className="sidebar-grip-icon" aria-hidden="true">
                          <GripDotsIcon />
                        </span>
                        <span className="sidebar-num-badge">{p}</span>
                        <span className="sidebar-item-label">Page {p}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="sidebar-hint">No pages match.</p>
              )
            ) : (
              <p className="sidebar-hint">Loading pages...</p>
            )}
          </div>
        )}

        {docKind === "tabular" && sheets.length > 0 && (
          <div className="sidebar-group">
            <div className="sidebar-section-label">
              <span>Sheets</span>
              <span className="sidebar-section-count">{sheets.length}</span>
            </div>
            {sheets.length > 1 && (
              <div className="sidebar-filter-wrap">
                <SearchIcon />
                <input
                  type="text"
                  className="sidebar-filter-input"
                  aria-label="Filter sheets"
                  placeholder="Filter sheets..."
                  value={sidebarListFilter}
                  onChange={(e) => setSidebarListFilter(e.target.value)}
                />
                {sidebarListFilter && (
                  <button
                    type="button"
                    className="sidebar-filter-clear"
                    aria-label="Clear sheet filter"
                    onClick={() => setSidebarListFilter("")}
                  >
                    <CloseIcon />
                  </button>
                )}
              </div>
            )}
            {filteredSheets.length > 0 ? (
              filteredSheets.map((s) => {
                const isDropAbove =
                  sidebarDragState?.kind === "sheet" &&
                  sidebarDragState.overId === s.index &&
                  sidebarDragState.side === "above";
                const isDropBelow =
                  sidebarDragState?.kind === "sheet" &&
                  sidebarDragState.overId === s.index &&
                  sidebarDragState.side === "below";
                return (
                  <button
                    key={s.index}
                    type="button"
                    draggable={!sidebarListFilter.trim() && orderedSheets.length > 1}
                    className={`sidebar-item sidebar-reorderable ${s.index === effectiveActiveTab.activeSheetIndex ? "active" : ""} ${isDropAbove ? "drop-above" : ""} ${isDropBelow ? "drop-below" : ""}`}
                    onClick={() => {
                      updateTab(currentTabId, (t) => ({ ...t, activeSheetIndex: s.index }));
                      dismissOverlaySidebar();
                    }}
                    onDragStart={(e) => {
                      e.stopPropagation();
                      e.dataTransfer.setData("application/x-folio-sheet", String(s.index));
                      e.dataTransfer.effectAllowed = "move";
                      setSidebarDragState({ kind: "sheet", fromId: s.index, overId: s.index, side: "below" });
                    }}
                    onDragOver={(e) => {
                      if (!sidebarDragState || sidebarDragState.kind !== "sheet") return;
                      e.preventDefault();
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      const side = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
                      if (sidebarDragState.overId !== s.index || sidebarDragState.side !== side) {
                        setSidebarDragState({ ...sidebarDragState, overId: s.index, side });
                      }
                    }}
                    onDrop={(e) => {
                      if (!sidebarDragState || sidebarDragState.kind !== "sheet") return;
                      e.preventDefault();
                      e.stopPropagation();
                      const fromSheetIdx = sidebarDragState.fromId;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const side = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
                      setSidebarDragState(null);
                      if (fromSheetIdx === s.index) return;
                      const currentOrder = orderedSheets.map((item) => item.index);
                      const fromPos = currentOrder.indexOf(fromSheetIdx);
                      const toPos = currentOrder.indexOf(s.index);
                      if (fromPos < 0 || toPos < 0) return;
                      const nextOrder = currentOrder.slice();
                      const [moved] = nextOrder.splice(fromPos, 1);
                      let insertAt = side === "above" ? toPos : toPos + 1;
                      if (fromPos < insertAt) insertAt -= 1;
                      nextOrder.splice(insertAt, 0, moved);
                      updateTab(currentTabId, (t) => ({ ...t, sheetOrder: nextOrder }));
                    }}
                    onDragEnd={() => setSidebarDragState(null)}
                  >
                    {orderedSheets.length > 1 && (
                      <span className="sidebar-grip-icon" aria-hidden="true">
                        <GripDotsIcon />
                      </span>
                    )}
                    <span className="sidebar-item-label">
                      {s.name}
                      {s.hidden ? " (hidden)" : ""}
                    </span>
                    {s.rowCount > 0 && s.colCount > 0 && (
                      <span className="sidebar-item-meta">
                        {s.rowCount.toLocaleString()}x{s.colCount}
                      </span>
                    )}
                  </button>
                );
              })
            ) : (
              <p className="sidebar-hint">No sheets match.</p>
            )}
          </div>
        )}

        {docKind === "pptx" && (
          <div className="sidebar-group">
            <div className="sidebar-section-label">
              <span>Slides</span>
              {effectiveActiveTab.pptxMeta && (
                <span className="sidebar-section-count">
                  {effectiveActiveTab.pptxMeta.slideCount}
                </span>
              )}
            </div>
            {effectiveActiveTab.pptxMeta && effectiveActiveTab.pptxMeta.slideCount > 1 && (
              <div className="sidebar-filter-wrap">
                <SearchIcon />
                <input
                  type="text"
                  className="sidebar-filter-input"
                  aria-label="Filter slides"
                  placeholder="Filter slides..."
                  value={sidebarListFilter}
                  onChange={(e) => setSidebarListFilter(e.target.value)}
                />
                {sidebarListFilter && (
                  <button
                    type="button"
                    className="sidebar-filter-clear"
                    aria-label="Clear slide filter"
                    onClick={() => setSidebarListFilter("")}
                  >
                    <CloseIcon />
                  </button>
                )}
              </div>
            )}
            {effectiveActiveTab.pptxMeta && effectiveActiveTab.pptxMeta.slideCount > 0 ? (
              filteredPptxSlides.length > 0 ? (
                <div className="sidebar-page-list" role="listbox" aria-label="Presentation slides">
                  {filteredPptxSlides.map(({ idx, title }) => {
                    const isCurrent = idx === effectiveActiveTab.pptxMeta?.slideIndex;
                    const isDropAbove =
                      sidebarDragState?.kind === "pptx" &&
                      sidebarDragState.overId === idx &&
                      sidebarDragState.side === "above";
                    const isDropBelow =
                      sidebarDragState?.kind === "pptx" &&
                      sidebarDragState.overId === idx &&
                      sidebarDragState.side === "below";
                    return (
                      <button
                        key={idx}
                        type="button"
                        role="option"
                        draggable={!sidebarListFilter.trim()}
                        aria-selected={isCurrent}
                        className={`sidebar-item sidebar-reorderable ${isCurrent ? "active" : ""} ${isDropAbove ? "drop-above" : ""} ${isDropBelow ? "drop-below" : ""}`}
                        onClick={() => {
                          pptxRefs.current[currentTabId]?.jumpToSlide(idx + 1);
                          dismissOverlaySidebar();
                        }}
                        onDragStart={(e) => {
                          e.stopPropagation();
                          e.dataTransfer.setData("application/x-folio-pptx-slide", String(idx));
                          e.dataTransfer.effectAllowed = "move";
                          setSidebarDragState({ kind: "pptx", fromId: idx, overId: idx, side: "below" });
                        }}
                        onDragOver={(e) => {
                          if (!sidebarDragState || sidebarDragState.kind !== "pptx") return;
                          e.preventDefault();
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const side = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
                          if (sidebarDragState.overId !== idx || sidebarDragState.side !== side) {
                            setSidebarDragState({ ...sidebarDragState, overId: idx, side });
                          }
                        }}
                        onDrop={(e) => {
                          if (!sidebarDragState || sidebarDragState.kind !== "pptx") return;
                          e.preventDefault();
                          e.stopPropagation();
                          const fromIdx = sidebarDragState.fromId;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const side = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
                          setSidebarDragState(null);
                          if (fromIdx === idx) return;
                          let targetIdx = side === "above" ? idx : idx + 1;
                          if (fromIdx < targetIdx) targetIdx -= 1;
                          if (targetIdx !== fromIdx) {
                            pptxRefs.current[currentTabId]?.reorderSlide(fromIdx, targetIdx);
                          }
                        }}
                        onDragEnd={() => setSidebarDragState(null)}
                      >
                        <span className="sidebar-grip-icon" aria-hidden="true">
                          <GripDotsIcon />
                        </span>
                        <span className="sidebar-num-badge">{idx + 1}</span>
                        <span className="sidebar-item-label">{title}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="sidebar-hint">No slides match.</p>
              )
            ) : (
              <p className="sidebar-hint">No slides found.</p>
            )}
          </div>
        )}

        {docKind === "image" && activeDoc && activeDoc.initial.kind === "image" && (
          <div className="sidebar-group">
            <div className="sidebar-section-label">Inspector</div>
            <dl className="inspector-list">
              <div className="inspector-row">
                <dt>Format</dt>
                <dd>{activeDoc.initial.formatLabel}</dd>
              </div>
              <div className="inspector-row">
                <dt>Dimensions</dt>
                <dd>
                  {effectiveActiveTab.imageMeta?.width || activeDoc.initial.width
                    ? `${effectiveActiveTab.imageMeta?.width || activeDoc.initial.width} x ${effectiveActiveTab.imageMeta?.height || activeDoc.initial.height}`
                    : "Unknown"}
                </dd>
              </div>
              <div className="inspector-row">
                <dt>File Size</dt>
                <dd>{formatBytes(activeDoc.metadata.sizeBytes)}</dd>
              </div>
              <div className="inspector-row">
                <dt>Zoom</dt>
                <dd>
                  {effectiveActiveTab.imageMeta?.zoomMode === "fit"
                    ? "Fit"
                    : `${effectiveActiveTab.imageMeta?.zoomPercent ?? 100}%`}
                </dd>
              </div>
            </dl>
          </div>
        )}

        {activeDoc && (
          <div className="sidebar-group sidebar-annotations-group">
            <button
              type="button"
              className="sidebar-section-toggle"
              aria-expanded={annotationsExpanded}
              onClick={() => setAnnotationsExpanded((v) => !v)}
            >
              <span className="sidebar-disclosure-icon">
                {annotationsExpanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
              </span>
              <span>Annotations</span>
              {activeAnnotations.length > 0 && (
                <span className="sidebar-section-count">{activeAnnotations.length}</span>
              )}
            </button>
            {annotationsExpanded && (
              <div className="sidebar-annotations-body">
                <div className="sidebar-annotations-controls">
                  <select
                    className="sort-select compact-sort-select"
                    aria-label="Filter annotations by type"
                    value={annotationFilter}
                    onChange={(e) => setAnnotationFilter(e.target.value as AnnotationType | "all")}
                  >
                    <option value="all">All types</option>
                    {ANNOTATION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {ANNOTATION_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="sidebar-mini-text-btn"
                    disabled={activeAnnotations.length === 0}
                    onClick={() => void handleExportAnnotations("json")}
                    title="Export annotations as .folio-notes.json"
                  >
                    JSON
                  </button>
                  <button
                    type="button"
                    className="sidebar-mini-text-btn"
                    disabled={activeAnnotations.length === 0}
                    onClick={() => void handleExportAnnotations("md")}
                    title="Export annotations as Markdown summary"
                  >
                    MD
                  </button>
                  <button
                    type="button"
                    className="sidebar-mini-text-btn"
                    onClick={() => annotationImportRef.current?.click()}
                    title="Import .folio-notes.json"
                  >
                    Import
                  </button>
                  <input
                    ref={annotationImportRef}
                    type="file"
                    accept="application/json,.json"
                    hidden
                    onChange={(e) => void handleImportAnnotationsFile(e)}
                  />
                </div>
                {filteredAnnotations.length > 0 ? (
                  <AnimatedList className="sidebar-annotations-list" staggerMs={20}>
                    {filteredAnnotations.map((ann) => (
                      <div key={ann.id} className="sidebar-annotation-row">
                        <button
                          type="button"
                          className="sidebar-annotation-jump"
                          onClick={() => handleJumpToAnnotation(ann)}
                          title={ann.comment || ann.text || ANNOTATION_TYPE_LABELS[ann.type]}
                        >
                          <span
                            className="annotation-color-dot"
                            style={{ background: ann.color }}
                            aria-hidden="true"
                          />
                          <span className="sidebar-annotation-copy">
                            <span className="sidebar-annotation-meta">
                              {ANNOTATION_TYPE_LABELS[ann.type]}
                              {activeTabDocKind === "pdf" ? ` · p.${ann.page}` : ""}
                            </span>
                            <span className="sidebar-annotation-text">
                              {ann.comment || ann.text || ANNOTATION_TYPE_LABELS[ann.type]}
                            </span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="icon-btn sidebar-annotation-del"
                          aria-label="Delete annotation"
                          title="Delete annotation"
                          onClick={() => handleDeleteAnnotation(ann.id)}
                        >
                          <TrashIcon />
                        </button>
                      </div>
                    ))}
                  </AnimatedList>
                ) : (
                  <p className="sidebar-hint">
                    {activeAnnotations.length === 0
                      ? "Select text or annotate to save notes here."
                      : "No annotations match this filter."}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        <div className="sidebar-group sidebar-recents-group">
          <button
            type="button"
            className="sidebar-section-toggle"
            aria-expanded={recentExpanded}
            onClick={() => setRecentExpanded((v) => !v)}
          >
            <span className="sidebar-disclosure-icon">
              {recentExpanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
            </span>
            <span>Recent Files</span>
          </button>
          {recentExpanded && (
            recentFiles.length > 0 ? (
              <>
                <div className="sidebar-recents-controls">
                  <div className="sidebar-filter-wrap">
                    <SearchIcon />
                    <input
                      type="text"
                      className="sidebar-filter-input"
                      aria-label="Filter recent files"
                      placeholder="Filter recents..."
                      value={recentFilter}
                      onChange={(e) => setRecentFilter(e.target.value)}
                    />
                    {recentFilter && (
                      <button
                        type="button"
                        className="sidebar-filter-clear"
                        aria-label="Clear recent files filter"
                        onClick={() => setRecentFilter("")}
                      >
                        <CloseIcon />
                      </button>
                    )}
                  </div>
                  <select
                    className="sort-select compact-sort-select"
                    aria-label="Sort recent files"
                    value={recentSort}
                    onChange={(e) => setRecentSort(e.target.value as RecentSortKey)}
                  >
                    <option value="date">Date</option>
                    <option value="name">Name</option>
                    <option value="type">Type</option>
                    <option value="size">Size</option>
                  </select>
                </div>
                {visibleRecentFiles.length > 0 ? (
                  <AnimatedList className="sidebar-recents-list" staggerMs={20}>
                    {visibleRecentFiles.map((item) => {
                      const isOpenHere =
                        Boolean(effectiveActiveTab.path) && effectiveActiveTab.path === item.path;
                      return (
                        <div
                          key={item.path}
                          className={`sidebar-file-row ${isOpenHere ? "is-active" : ""}`}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData("application/x-folio-file-path", item.path);
                            e.dataTransfer.effectAllowed = "copyMove";
                          }}
                          onMouseEnter={(e) =>
                            scheduleHoverCard(
                              {
                                badge: item.badge,
                                name: item.name,
                                path: item.path,
                                sizeBytes: item.sizeBytes,
                                pinned: item.pinned,
                                tags: item.tags,
                              },
                              e.currentTarget
                            )
                          }
                          onMouseLeave={clearHoverCard}
                        >
                          <button
                            type="button"
                            className={`sidebar-item sidebar-recent-item ${isOpenHere ? "active" : ""}`}
                            aria-current={isOpenHere ? "page" : undefined}
                            onClick={() => {
                              clearHoverCard();
                              void loadPath(item.path);
                              dismissOverlaySidebar();
                            }}
                            title={item.path}
                          >
                            <FileKindIcon kind={item.badge} />
                            <span className="sidebar-item-label">{item.name}</span>
                            {recentSort === "size" && item.sizeBytes !== undefined && (
                              <span className="sidebar-item-meta tabular-nums">
                                {formatBytes(item.sizeBytes)}
                              </span>
                            )}
                            {item.pinned && (
                              <span className="sidebar-pin-dot" title="Pinned">
                                <PinIcon filled />
                              </span>
                            )}
                          </button>
                          <button
                            type="button"
                            className={`sidebar-row-action ${item.pinned ? "is-pinned" : ""}`}
                            aria-label={item.pinned ? `Unpin ${item.name}` : `Pin ${item.name}`}
                            title={item.pinned ? "Unpin file" : "Pin file"}
                            onClick={() =>
                              setWorkspaceGroups((prev) => togglePinFile(prev, item.path))
                            }
                          >
                            <PinIcon filled={item.pinned} />
                          </button>
                          {workspaceGroups.groups.length > 0 && (
                            <button
                              type="button"
                              className="sidebar-row-action"
                              aria-label={`Add ${item.name} to first group`}
                              title={`Add to "${workspaceGroups.groups[0].name}"`}
                              onClick={() => {
                                const target = workspaceGroups.groups[0];
                                setWorkspaceGroups((prev) =>
                                  addFileToGroup(prev, target.id, item.path)
                                );
                                setToast(`Added to "${target.name}"`);
                              }}
                            >
                              <PlusIcon />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </AnimatedList>
                ) : (
                  <p className="sidebar-hint">No recent files match.</p>
                )}
              </>
            ) : (
              <p className="sidebar-hint">Opened files will appear here.</p>
            )
          )}
        </div>
      </SplitSidebar>

      <section className={`content-column ${isDocScrolled ? "scrolled" : ""} ${showStatsBar ? "has-stats-bar" : ""}`}>
        {focusMode && (
          <div className="focus-exit-wrap">
            <button
              type="button"
              className="focus-exit-pill"
              onClick={toggleFocusMode}
              title="Exit Focus Mode (Esc or Cmd+Option+F)"
            >
              <FocusModeIcon />
              <span>Exit Focus</span>
            </button>
          </div>
        )}
        <div className="top-chrome" aria-hidden={focusMode} inert={focusMode}>
          <header className="toolbar" data-tauri-drag-region>
            <div className="toolbar-zone toolbar-left" data-tauri-drag-region>
              <button
                className={`toolbar-icon-btn ${effectiveSidebarOpen ? "is-active" : ""}`}
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                aria-label="Toggle Sidebar"
                title="Toggle Sidebar (Cmd+Ctrl+S or Cmd+B)"
              >
                <SidebarIcon size={TOOLBAR_ICON_SIZE} />
              </button>
            </div>

            <div className="toolbar-zone toolbar-center" data-tauri-drag-region>
              {activeDoc ? (
                <div className="toolbar-doc-meta" data-tauri-drag-region>
                  <div className="toolbar-title-row" data-tauri-drag-region>
                    {activeBadge && <FileKindIcon kind={activeBadge} />}
                    <span className="toolbar-title">{activeDoc.metadata.fileName}</span>
                    {effectiveActiveTab.isDirty && !saveStatusText && (
                      <span className="dirty-dot" title="Unsaved changes" aria-label="Unsaved changes" />
                    )}
                    {(docKind === "markdown" || docKind === "docx") &&
                      effectiveActiveTab.zoomPercent !== 100 && (
                        <button
                          type="button"
                          className="zoom-pill"
                          onClick={() => handleZoom("reset")}
                          title="Reset zoom (Cmd+0)"
                        >
                          {effectiveActiveTab.zoomPercent}%
                        </button>
                      )}
                  </div>
                  {(activeMetaSubtitle || saveStatusText) && (
                    <button
                      type="button"
                      className="toolbar-subtitle toolbar-subtitle-btn"
                      onClick={() => runAction("file-info")}
                      title="Open Smart File Info (Cmd+I)"
                    >
                      {activeMetaSubtitle}
                      {activeMetaSubtitle && saveStatusText && " · "}
                      {saveStatusText && (
                        <span className={`save-status-label is-${activeSaveStatus}`}>
                          {activeSaveStatus === "unsaved" && (
                            <span className="save-status-dot" aria-hidden="true" />
                          )}
                          {saveStatusText}
                        </span>
                      )}
                    </button>
                  )}
                </div>
              ) : (
                <div className="toolbar-brand-center" data-tauri-drag-region>
                  <FolioMark size={18} />
                  <span className="toolbar-wordmark">folio</span>
                </div>
              )}
            </div>

            <div className="toolbar-zone toolbar-right" data-tauri-drag-region>
              <button
                className={`toolbar-icon-btn ${showSearch ? "is-active" : ""}`}
                type="button"
                disabled={!activeDoc}
                onClick={() => (showSearch ? dismissFind(true) : showFind())}
                aria-label="Find in document"
                title="Find (Cmd+F)"
              >
                <SearchIcon size={TOOLBAR_ICON_SIZE} />
              </button>
              <button
                className={`toolbar-icon-btn ${exportModalOpen ? "is-active" : ""}`}
                type="button"
                disabled={!activeDoc}
                onClick={() => runAction("export")}
                aria-label="Share or export document"
                title="Share / Export (Cmd+Shift+E)"
              >
                <ExportIcon size={TOOLBAR_ICON_SIZE} />
              </button>
              <button
                className={`toolbar-icon-btn ${effectiveActiveTab.editMode ? "is-active" : ""}`}
                type="button"
                disabled={!activeDoc}
                onClick={toggleEdit}
                aria-label={effectiveActiveTab.editMode ? "Done editing" : "Edit document"}
                aria-pressed={effectiveActiveTab.editMode}
                title={effectiveActiveTab.editMode ? "Done Editing (Cmd+E)" : "Edit Document (Cmd+E)"}
              >
                {effectiveActiveTab.editMode ? (
                  <CheckIcon size={TOOLBAR_ICON_SIZE} />
                ) : (
                  <EditIcon size={TOOLBAR_ICON_SIZE} />
                )}
              </button>
              <button
                className={`toolbar-icon-btn ${inspectorMode === "expanded" ? "is-active" : ""}`}
                type="button"
                onClick={() => runAction("toggle-inspector")}
                aria-label="Toggle Inspector"
                aria-pressed={inspectorMode === "expanded"}
                title="Toggle Inspector (Cmd+Option+0)"
              >
                <InspectorRightIcon size={TOOLBAR_ICON_SIZE} />
              </button>
              <div ref={moreMenuRef} className="toolbar-more-wrap">
                <button
                  className={`toolbar-icon-btn ${moreMenuOpen ? "is-active" : ""}`}
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={moreMenuOpen}
                  aria-label="More actions"
                  title="More Actions"
                  onClick={() => setMoreMenuOpen((v) => !v)}
                >
                  <MoreHorizontalIcon size={TOOLBAR_ICON_SIZE} />
                </button>
                {moreMenuOpen && (
                  <div className="toolbar-more-menu" role="menu" aria-label="More workspace actions">
                    <button
                      type="button"
                      role="menuitem"
                      className={`popover-item ${canvasMode ? "is-active" : ""}`}
                      title="Workspace Canvas (Cmd+Shift+G)"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setCanvasMode((v) => !v);
                      }}
                    >
                      <CanvasGridIcon />
                      <span>Workspace Canvas</span>
                      <kbd className="popover-kbd">Cmd+Shift+G</kbd>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={`popover-item ${isSplitActive && !canvasMode ? "is-active" : ""}`}
                      title="Toggle Split View (Cmd+\)"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setCanvasMode(false);
                        toggleSplitView();
                      }}
                    >
                      <SplitViewIcon />
                      <span>Split View</span>
                      <kbd className="popover-kbd">Cmd+\</kbd>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={`popover-item ${focusMode ? "is-active" : ""}`}
                      title="Toggle Focus Mode (Cmd+Opt+F)"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        toggleFocusMode();
                      }}
                    >
                      <FocusModeIcon />
                      <span>Focus Mode</span>
                      <kbd className="popover-kbd">Cmd+Opt+F</kbd>
                    </button>
                    <div className="popover-sep" role="separator" />
                    <ResponsivePreviewControl
                      state={
                        responsiveMap[
                          tabResponsiveStorageKey(effectiveActiveTab.id, effectiveActiveTab.path)
                        ] ?? DEFAULT_RESPONSIVE_STATE
                      }
                      onSelectPreset={(preset) =>
                        updateResponsiveForTab(
                          effectiveActiveTab.id,
                          effectiveActiveTab.path,
                          (prev) => ({ ...prev, preset })
                        )
                      }
                      onRotate={() =>
                        updateResponsiveForTab(
                          effectiveActiveTab.id,
                          effectiveActiveTab.path,
                          toggleResponsiveOrientation
                        )
                      }
                    />
                    <div className="popover-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className={`popover-item ${fileInfoOpen ? "is-active" : ""}`}
                      disabled={!activeDoc}
                      title="Smart File Info (Cmd+I)"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        runAction("file-info");
                      }}
                    >
                      <InfoIcon />
                      <span>File Info</span>
                      <kbd className="popover-kbd">Cmd+I</kbd>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={`popover-item ${toolsOpen ? "is-active" : ""}`}
                      title="Document Tools (Cmd+Shift+T)"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setSettingsOpen(false);
                        setAiOpen(false);
                        setToolsInitialId(null);
                        setToolsOpen((v) => !v);
                      }}
                    >
                      <ToolsIcon />
                      <span>Document Tools</span>
                      <kbd className="popover-kbd">Cmd+Shift+T</kbd>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={`popover-item ${aiOpen ? "is-active" : ""}`}
                      title="Document Chat (Cmd+Shift+J)"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        toggleChat();
                      }}
                    >
                      <ChatIcon />
                      <span>Document Chat</span>
                      <kbd className="popover-kbd">Cmd+Shift+J</kbd>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-item"
                      title="Connect Claude, Cursor, Codex, VS Code, Windsurf, Zed, or ChatGPT via MCP"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setSettingsOpen(false);
                        setToolsOpen(false);
                        setAiOpen(false);
                        setConnectAiGroupScope(null);
                        setConnectAiScopeMode(activeDoc && effectiveActiveTab.path ? "file" : "all");
                        setConnectAiOpen(true);
                      }}
                    >
                      <PlugIcon />
                      <span>Connect to AI</span>
                    </button>
                    {docKind === "pdf" && (
                      <button
                        type="button"
                        role="menuitem"
                        className="popover-item"
                        title="Fill & Sign PDF with SHA-256 audit trail"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          setEsignOpen(true);
                        }}
                      >
                        <SignatureIcon />
                        <span>E-Sign PDF</span>
                      </button>
                    )}
                    <div className="popover-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-item"
                      title={`Appearance: ${themeModeLabel(themeSettings.themeMode)} (Cmd+Shift+D)`}
                      onClick={() => {
                        cycleTheme();
                      }}
                    >
                      <ThemeModeIcon mode={themeSettings.themeMode} />
                      <span>Appearance ({themeModeLabel(themeSettings.themeMode)})</span>
                      <kbd className="popover-kbd">Cmd+Shift+D</kbd>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className={`popover-item ${settingsOpen ? "is-active" : ""}`}
                      title="Settings (Cmd+,)"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setAiOpen(false);
                        setToolsOpen(false);
                        setSettingsOpen((v) => !v);
                      }}
                    >
                      <SettingsIcon />
                      <span>Settings</span>
                      <kbd className="popover-kbd">Cmd+,</kbd>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="popover-item"
                      title="About Folio"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setAboutTab("overview");
                        setAboutOpen(true);
                      }}
                    >
                      <InfoIcon />
                      <span>About Folio</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          {showTabStrip && (
            <nav ref={tabStripRef} className="tab-strip" aria-label="Open documents">
              <div className="tab-strip-scroll" role="tablist">
                {tabs.map((tab, idx) => {
                  const isActive = tab.id === currentTabId;
                  const isSecondary = tab.id === effectiveSplitTab?.id;
                  const badge = tabBadgeKind(tab);
                  const title = tabDisplayTitle(tab);
                  return (
                    <div
                      key={tab.id}
                      role="tab"
                      aria-selected={isActive}
                      tabIndex={isActive ? 0 : -1}
                      draggable
                      className={`doc-tab ${isActive ? "is-active" : ""} ${isSecondary ? "is-split-pinned" : ""} ${draggedTabId === tab.id ? "is-dragging" : ""} ${dropTargetTab?.id === tab.id ? `drop-${dropTargetTab.side}` : ""}`}
                      onClick={() => {
                        if (isSecondary) {
                          setActivePane("secondary");
                        } else {
                          setActiveTabId(tab.id);
                          setActivePane("primary");
                        }
                      }}
                      onDragStart={(e) => {
                        draggingTabIdRef.current = tab.id;
                        setDraggedTabId(tab.id);
                        e.dataTransfer.setData(TAB_DRAG_MIME, tab.id);
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragOver={(e) => {
                        if (!isInternalTabDrag(e)) return;
                        e.preventDefault();
                        e.stopPropagation();
                        e.dataTransfer.dropEffect = "move";
                        const fromId = draggingTabIdRef.current;
                        if (!fromId || fromId === tab.id) {
                          setDropTargetTab(null);
                          return;
                        }
                        const fromIdx = tabsRef.current.findIndex((t) => t.id === fromId);
                        const side = fromIdx < idx ? "after" : "before";
                        setDropTargetTab((prev) =>
                          prev?.id === tab.id && prev.side === side ? prev : { id: tab.id, side }
                        );
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          setDropTargetTab((prev) => (prev?.id === tab.id ? null : prev));
                        }
                      }}
                      onDrop={(e) => {
                        if (!isInternalTabDrag(e)) return;
                        e.preventDefault();
                        e.stopPropagation();
                        const fromId = e.dataTransfer.getData(TAB_DRAG_MIME) || draggingTabIdRef.current;
                        if (fromId && fromId !== tab.id) {
                          setTabs((prev) => reorderTabs(prev, fromId, tab.id));
                        }
                        draggingTabIdRef.current = null;
                        setDraggedTabId(null);
                        setDropTargetTab(null);
                      }}
                      onDragEnd={() => {
                        draggingTabIdRef.current = null;
                        setDraggedTabId(null);
                        setDropTargetTab(null);
                        setTabWorkspaceDropZone("none");
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setActiveTabId(tab.id);
                        }
                      }}
                      onMouseEnter={(e) => {
                        if (draggedTabId) return;
                        scheduleHoverCard(
                          {
                            badge,
                            name: title,
                            path: tab.path,
                            sizeBytes: tab.doc?.metadata.sizeBytes,
                            pinned: isFilePinned(workspaceGroups, tab.path),
                            tags: getFileTags(workspaceGroups, tab.path),
                            excerpt: tab.doc ? buildCardExcerpt(tab).slice(0, 2).join(" ") : undefined,
                          },
                          e.currentTarget
                        );
                      }}
                      onMouseLeave={clearHoverCard}
                      title={`${tab.path ?? "Welcome"}${idx < 9 ? ` (Cmd+${idx + 1})` : ""}`}
                    >
                      {badge === "HOME" ? (
                        <span className="tab-home-icon">
                          <HomeTabIcon />
                        </span>
                      ) : (
                        <FileKindIcon kind={badge} />
                      )}
                      <span className="doc-tab-title">
                        {tab.loading ? `Opening ${title}...` : title}
                      </span>
                      {tab.isDirty && (
                        <span className="dirty-dot tab-dirty-dot" title="Unsaved changes" />
                      )}
                      <button
                        type="button"
                        className="doc-tab-close"
                        aria-label={`Close ${title}`}
                        title={`Close ${title} (Cmd+W)`}
                        onClick={(e) => {
                          e.stopPropagation();
                          requestCloseTab(tab.id);
                        }}
                      >
                        <CloseIcon />
                      </button>
                    </div>
                  );
                })}
                <button
                  type="button"
                  className="tab-add-btn"
                  onClick={openWelcomeTab}
                  title="New Tab (Cmd+T)"
                  aria-label="New tab"
                >
                  <PlusIcon />
                </button>
              </div>
            </nav>
          )}
        </div>

        {activeDoc && !canvasMode && !focusMode && (
          <div className="doc-header-meta-bar">
            <span className="doc-header-meta-label" title={effectiveActiveTab.path ?? activeDoc.metadata.fileName}>
              {activeDoc.metadata.fileName}
              {activeMetaSubtitle ? ` · ${activeMetaSubtitle}` : ""}
            </span>
            <PageAiActions
              fileName={activeDoc.metadata.fileName}
              filePath={effectiveActiveTab.path}
              docKind={activeDoc.metadata.kind}
              readDocumentText={readActiveDocTextForAi}
              onAskAboutPage={openChatWithPrompt}
              onConnectAi={() => {
                setConnectAiGroupScope(null);
                setConnectAiScopeMode(effectiveActiveTab.path ? "file" : "all");
                setConnectAiOpen(true);
              }}
              onNotify={(msg) => setToast(msg)}
            />
          </div>
        )}

        {showSearch && (
          <div className="search-cluster" role="search">
            <SearchIcon />
            <input
              ref={searchInputRef}
              autoFocus
              aria-label="Find in document"
              className="mac-search"
              placeholder="Find in document..."
              value={effectiveActiveTab.searchQuery}
              onChange={(e) =>
                updateTab(currentTabId, (t) => ({ ...t, searchQuery: e.target.value }))
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (e.shiftKey) handlePrevMatch();
                  else handleNextMatch();
                }
              }}
            />
            {showMatchControls && (
              <>
                <span className="match-pill" role="status">
                  {effectiveActiveTab.matchState.totalMatches > 0
                    ? `${effectiveActiveTab.matchState.currentMatch} / ${effectiveActiveTab.matchState.totalMatches}`
                    : "0"}
                </span>
                <button
                  className="icon-btn find-nav-btn"
                  type="button"
                  disabled={effectiveActiveTab.matchState.totalMatches === 0}
                  onClick={handlePrevMatch}
                  aria-label="Previous match"
                  title="Previous match (Shift+Enter)"
                >
                  <ChevronUpIcon />
                </button>
                <button
                  className="icon-btn find-nav-btn"
                  type="button"
                  disabled={effectiveActiveTab.matchState.totalMatches === 0}
                  onClick={handleNextMatch}
                  aria-label="Next match"
                  title="Next match (Enter)"
                >
                  <ChevronDownIcon />
                </button>
              </>
            )}
            <button
              type="button"
              className="icon-btn find-nav-btn"
              onClick={() => dismissFind(true)}
              aria-label="Close Find"
              title="Close Find (Esc)"
            >
              <CloseIcon />
            </button>
          </div>
        )}

        <JumpPopover
          open={jumpOpen && Boolean(activeDoc)}
          label={jumpMeta.label}
          placeholder={jumpMeta.placeholder}
          maxValue={jumpMeta.maxValue}
          headings={
            activeDoc?.initial.kind === "markdown" || activeDoc?.initial.kind === "docx"
              ? headings
              : undefined
          }
          onSubmitNumber={handleJumpSubmit}
          onSelectHeading={handleSelectHeading}
          onClose={() => setJumpOpen(false)}
        />

        {bannerError && (
          <div className="error-banner" role="alert">
            <span>{bannerError}</span>
            <button
              type="button"
              className="banner-dismiss"
              onClick={() => setBannerError(null)}
              aria-label="Dismiss error"
            >
              <CloseIcon />
            </button>
          </div>
        )}

        {effectiveActiveTab.diskChanged && effectiveActiveTab.path && (
          <div className="disk-changed-banner">
            <span>File changed on disk.</span>
            <button
              className="mac-btn primary pill-tool"
              type="button"
              onClick={() =>
                void loadPath(effectiveActiveTab.path!, {
                  forceReload: true,
                  targetTabId: effectiveActiveTab.id,
                })
              }
            >
              Reload
            </button>
            <button
              className="mac-btn pill-tool"
              type="button"
              onClick={() => updateTab(effectiveActiveTab.id, (t) => ({ ...t, diskChanged: false }))}
            >
              Dismiss
            </button>
          </div>
        )}

        {toast && <div className="toast-banner" role="status">{toast}</div>}

        {canvasMode && (
          <Suspense fallback={<ViewerFallback label="Loading canvas..." />}>
            <WorkspaceCanvas
              ref={workspaceCanvasRef}
              items={canvasCardItems}
              isFileDragging={isDragging && fileDropZone === "canvas"}
              onOpenCard={(tabId) => {
                setActiveTabId(tabId);
                setActivePane("primary");
                setCanvasMode(false);
              }}
              onSplitCard={(tabId) => {
                if (tabId === currentTabId) {
                  const other = tabs.find((t) => t.id !== tabId);
                  if (other) {
                    setSplitTabId(other.id);
                    setActivePane("primary");
                  }
                } else {
                  setSplitTabId(tabId);
                  setActivePane("secondary");
                }
                setCanvasMode(false);
              }}
              onCloseCard={(tabId) => requestCloseTab(tabId)}
              onOpenFile={() => void pickFile()}
              onExitCanvas={() => setCanvasMode(false)}
              onCardHover={(item, rect) => {
                if (hoverTimerRef.current !== null) window.clearTimeout(hoverTimerRef.current);
                hoverTimerRef.current = window.setTimeout(() => {
                  hoverTimerRef.current = null;
                  setHoverCard({
                    badge: item.badge,
                    name: item.title,
                    path: item.path,
                    pinned: item.pinned,
                    tags: item.tags,
                    excerpt: item.excerptLines.slice(0, 2).join(" "),
                    anchorRect: {
                      left: rect.left,
                      top: rect.top,
                      right: rect.right,
                      bottom: rect.bottom,
                      width: rect.width,
                      height: rect.height,
                    },
                  });
                }, 320);
              }}
              onCardHoverEnd={clearHoverCard}
            />
          </Suspense>
        )}

        <div
          ref={tabPanelsRef}
          className={`tab-panels ${isSplitActive ? "is-split" : ""} ${draggingSplit ? "is-dragging-split" : ""} ${canvasMode ? "is-canvas-hidden" : ""}`}
          style={
            isSplitActive
              ? {
                  gridTemplateColumns: `minmax(0, ${splitRatio}fr) 1px minmax(0, ${1 - splitRatio}fr)`,
                  gridTemplateRows: "minmax(0, 1fr)",
                }
              : undefined
          }
          onDragOver={(e) => {
            if (!draggedTabId || canvasMode) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            const rect = e.currentTarget.getBoundingClientRect();
            const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
            if (isSplitActive) {
              setTabWorkspaceDropZone(relX < 0.5 ? "left" : "right");
            } else if (relX >= 0.65) {
              setTabWorkspaceDropZone("split");
            } else {
              setTabWorkspaceDropZone("none");
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setTabWorkspaceDropZone("none");
            }
          }}
          onDrop={(e) => {
            if (!isInternalTabDrag(e) || canvasMode) return;
            const fromId = e.dataTransfer.getData(TAB_DRAG_MIME) || draggingTabIdRef.current;
            const zone = tabWorkspaceDropZoneRef.current;
            draggingTabIdRef.current = null;
            setDraggedTabId(null);
            setDropTargetTab(null);
            setTabWorkspaceDropZone("none");
            if (!fromId || zone === "none") return;
            e.preventDefault();
            e.stopPropagation();
            if (zone === "split") {
              if (fromId === currentTabId) {
                const other = tabsRef.current.find((t) => t.id !== fromId);
                if (other) {
                  setActiveTabId(other.id);
                  setSplitTabId(fromId);
                  setActivePane("secondary");
                }
              } else {
                setSplitTabId(fromId);
                setActivePane("secondary");
              }
            } else if (zone === "left") {
              if (fromId === splitTabIdRef.current) {
                const prevPrimary = activeTabIdRef.current;
                setActiveTabId(fromId);
                setSplitTabId(prevPrimary);
              } else {
                setActiveTabId(fromId);
              }
              setActivePane("primary");
            } else if (zone === "right") {
              if (fromId === activeTabIdRef.current) {
                const prevSecondary = splitTabIdRef.current;
                if (prevSecondary) {
                  setActiveTabId(prevSecondary);
                  setSplitTabId(fromId);
                }
              } else {
                setSplitTabId(fromId);
              }
              setActivePane("secondary");
            }
          }}
        >
          {draggedTabId && !canvasMode && (
            <div className="tab-split-drop-overlay" aria-hidden="true">
              {isSplitActive ? (
                <>
                  <div className={`workspace-drop-zone is-left ${tabWorkspaceDropZone === "left" ? "is-over" : ""}`}>
                    <span className="drop-overlay-badge">Assign to Left Pane</span>
                  </div>
                  <div className={`workspace-drop-zone is-right ${tabWorkspaceDropZone === "right" ? "is-over" : ""}`}>
                    <span className="drop-overlay-badge">Assign to Right Pane</span>
                  </div>
                </>
              ) : (
                <div className={`workspace-drop-zone is-split-edge ${tabWorkspaceDropZone === "split" ? "is-over" : ""}`}>
                  <span className="drop-overlay-badge">Drop here to Split View</span>
                </div>
              )}
            </div>
          )}
          {isSplitActive && (
            <div
              className={`pane-divider split-workspace-divider ${draggingSplit ? "is-dragging" : ""}`}
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="Resize split view"
              aria-valuemin={25}
              aria-valuemax={75}
              aria-valuenow={Math.round(splitRatio * 100)}
              title="Drag to resize, double-click to reset 50/50"
              style={{ gridColumn: 2, gridRow: 1 }}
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
          )}
          {tabs.map((tab) => {
            const isPrimary = tab.id === currentTabId;
            const isSecondary = isSplitActive && tab.id === effectiveSplitTab?.id;
            const isVisible = isPrimary || isSecondary;
            const isActive = isPrimary;
            const isPaneFocused = isSplitActive
              ? (isPrimary && activePane === "primary") ||
                (isSecondary && activePane === "secondary")
              : isPrimary;
            const doc = tab.doc;
            const isLockedPane =
              doc?.initial.kind === "tabular" ||
              doc?.initial.kind === "pdf" ||
              doc?.initial.kind === "pptx" ||
              doc?.initial.kind === "json" ||
              doc?.initial.kind === "image" ||
              ((doc?.initial.kind === "markdown" || doc?.initial.kind === "docx") && tab.editMode);

            return (
              <div
                key={tab.id}
                ref={(el) => {
                  scrollRefs.current[tab.id] = el;
                }}
                tabIndex={-1}
                className={`content-scroll tab-panel ${isLockedPane ? "is-locked-pane" : ""} ${isVisible ? "is-active" : "is-hidden"} ${isSecondary ? "is-split-secondary" : ""} ${isPrimary && isSplitActive ? "is-split-primary" : ""} ${isPaneFocused && isSplitActive ? "is-pane-focused" : ""}`}
                style={
                  isSplitActive && isVisible
                    ? { gridColumn: isPrimary ? 1 : 3, gridRow: 1 }
                    : undefined
                }
                aria-hidden={!isVisible}
                inert={saving}
                onMouseDown={() => {
                  if (!isSplitActive) return;
                  if (isSecondary) setActivePane("secondary");
                  else if (isPrimary) setActivePane("primary");
                }}
                onScroll={(e) => {
                  const nextScrolled = e.currentTarget.scrollTop > 4;
                  if (tab.scrolled !== nextScrolled) {
                    updateTab(tab.id, (t) => ({ ...t, scrolled: nextScrolled }));
                  }
                  if (
                    tab.doc?.initial.kind === "markdown" ||
                    tab.doc?.initial.kind === "docx"
                  ) {
                    syncActiveHeading(tab.id);
                  }
                }}
              >
                {isSecondary && (
                  <div className="split-pane-header">
                    <span className="split-pane-label">
                      <FileKindIcon kind={tabBadgeKind(tab)} />
                      <span className="split-pane-title">{tabDisplayTitle(tab)}</span>
                    </span>
                    <div className="split-pane-actions">
                      {tabs.length > 2 && (
                        <select
                          className="split-pane-select"
                          aria-label="Choose tab for secondary pane"
                          value={tab.id}
                          onChange={(e) => setSplitTabId(e.target.value)}
                        >
                          {tabs
                            .filter((candidate) => candidate.id !== currentTabId)
                            .map((candidate) => (
                              <option key={candidate.id} value={candidate.id}>
                                {tabDisplayTitle(candidate)}
                              </option>
                            ))}
                        </select>
                      )}
                      <button
                        type="button"
                        className="icon-btn split-pane-close"
                        onClick={() => {
                          setSplitTabId(null);
                          setActivePane("primary");
                        }}
                        aria-label="Close split view"
                        title="Close split view (Cmd+\)"
                      >
                        <CloseIcon />
                      </button>
                    </div>
                  </div>
                )}
                {tab.loading && (
                  <section className="state-stage" role="status" aria-live="polite">
                    <div className="doc-loading-card">
                      <div className="loading-header">
                        <div className="spinner-ring" aria-hidden="true" />
                        <div className="loading-copy">
                          <strong>
                            Opening {tab.loadingPath ? splitDisplayPath(tab.loadingPath).name : "document"}
                          </strong>
                          <p>
                            {tab.loadingPath
                              ? splitDisplayPath(tab.loadingPath).dir
                              : "Preparing document view..."}
                          </p>
                        </div>
                      </div>
                      <div className="skeleton-doc" aria-hidden="true">
                        <span className="skeleton-line skeleton-title w-55" />
                        <div className="skeleton-block">
                          <span className="skeleton-line w-100" />
                          <span className="skeleton-line w-92" />
                          <span className="skeleton-line w-78" />
                        </div>
                        <span className="skeleton-line skeleton-sub w-40" />
                        <div className="skeleton-block">
                          <span className="skeleton-line w-96" />
                          <span className="skeleton-line w-85" />
                          <span className="skeleton-line w-60" />
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {!tab.loading && tab.error && (
                  <section className="state-stage" role="alert">
                    <div className="error-state-card">
                      <div className="error-state-icon" aria-hidden="true">
                        <AlertIcon />
                      </div>
                      <h2>{tab.error.title}</h2>
                      <p>{tab.error.description}</p>
                      {tab.errorPath && (
                        <div className="error-path-pill" title={tab.errorPath}>
                          <FileKindIcon kind={fileBadgeFromPath(tab.errorPath)} />
                          <span>{splitDisplayPath(tab.errorPath).name}</span>
                        </div>
                      )}
                      {tab.error.detail && (
                        <pre className="error-detail-box">{tab.error.detail}</pre>
                      )}
                      <div className="error-state-actions">
                        <button
                          className="mac-btn primary"
                          type="button"
                          onClick={() => void pickFile(undefined, tab.id)}
                        >
                          Open Another File
                        </button>
                        <button
                          className="mac-btn"
                          type="button"
                          onClick={() => requestCloseTab(tab.id)}
                        >
                          Close Tab
                        </button>
                      </div>
                    </div>
                  </section>
                )}

                {!tab.loading && !tab.error && !doc && (
                  <section className="welcome-state">
                    <div className="welcome-inner">
                      <header className="welcome-header">
                        <div className="welcome-hero-row">
                          <FolderFloat
                            ariaLabel="Folio workspace folder preview"
                            caption="Hover or click"
                          />
                          <div className="welcome-hero-copy">
                            <div className="welcome-brand">
                              <FolioMark size={38} />
                              <h1>folio</h1>
                            </div>
                            <p>Open, read, and edit any document instantly.</p>
                            {pinnedClusterItems.length > 0 && (
                              <div className="welcome-pinned-row">
                                <PinCluster
                                  items={pinnedClusterItems}
                                  label="Pinned"
                                  compact
                                  onSelect={(item) => void loadPath(item.id)}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      </header>

                      <div className={`welcome-dropzone ${isDragging ? "drag-active" : ""}`}>
                        <p className="welcome-drop-label">
                          {isDragging
                            ? "Release to open in a new tab"
                            : "Drop a file anywhere in this window, or choose one below."}
                        </p>
                        <div className="welcome-actions">
                          <button
                            className="ink-pill-btn welcome-open-btn"
                            type="button"
                            onClick={() => void pickFile()}
                          >
                            <span>Open File</span>
                            <span className="lime-arrow-badge" aria-hidden="true">
                              <ArrowRightIcon />
                            </span>
                          </button>
                          <button
                            className="mac-btn welcome-secondary-btn"
                            type="button"
                            onClick={() => void browseSamples()}
                          >
                            Browse Samples
                          </button>
                        </div>
                        <div className="welcome-format-chips" aria-label="Supported formats">
                          {FORMAT_CHIPS.map((chip) => (
                            <span key={chip.label} className="format-chip">
                              <FileKindIcon kind={chip.badge} />
                              <span>{chip.label}</span>
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="welcome-lower-grid">
                        <div className="welcome-section">
                          <div className="welcome-section-head">
                            <span className="welcome-section-label">Recent Files</span>
                            <div className="welcome-section-head-actions">
                              {recentFiles.length > 0 && (
                                <select
                                  className="sort-select compact-sort-select"
                                  aria-label="Sort recent files"
                                  value={recentSort}
                                  onChange={(e) => setRecentSort(e.target.value as RecentSortKey)}
                                >
                                  <option value="date">Date</option>
                                  <option value="name">Name</option>
                                  <option value="type">Type</option>
                                  <option value="size">Size</option>
                                </select>
                              )}
                              {recentFiles.length > 0 && (
                                <button
                                  className="welcome-clear-btn"
                                  type="button"
                                  onClick={clearRecentFiles}
                                >
                                  Clear
                                </button>
                              )}
                            </div>
                          </div>
                          {recentFiles.length > 0 && (
                            <div className="sidebar-format-filter-bar welcome-format-filter-bar" role="group" aria-label="Filter recent files by format">
                              {FORMAT_FILTER_CHIPS.map((chip) => {
                                const active = sidebarFormatFilter === chip;
                                return (
                                  <button
                                    key={chip}
                                    type="button"
                                    aria-pressed={active}
                                    className={`format-filter-chip ${active ? "is-active" : ""}`}
                                    onClick={() =>
                                      setSidebarFormatFilter((cur) => (cur === chip && chip !== "All" ? "All" : chip))
                                    }
                                  >
                                    {chip}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                          {recentFiles.length > 1 && (
                            <div className="welcome-filter-wrap">
                              <SearchIcon />
                              <input
                                type="text"
                                className="sidebar-filter-input"
                                aria-label="Filter recent files on welcome screen"
                                placeholder="Filter recent files..."
                                value={recentFilter}
                                onChange={(e) => setRecentFilter(e.target.value)}
                              />
                              {recentFilter && (
                                <button
                                  type="button"
                                  className="sidebar-filter-clear"
                                  aria-label="Clear recent files filter"
                                  onClick={() => setRecentFilter("")}
                                >
                                  <CloseIcon />
                                </button>
                              )}
                            </div>
                          )}
                          {recentFiles.length > 0 ? (
                            visibleRecentFiles.length > 0 ? (
                              <AnimatedList as="ul" className="recent-list" staggerMs={26}>
                                {visibleRecentFiles.slice(0, 6).map((item) => (
                                  <li key={item.path}>
                                    <button
                                      className="recent-item"
                                      type="button"
                                      onClick={() => void loadPath(item.path)}
                                      title={item.path}
                                    >
                                      <span className="recent-item-left">
                                        <FileKindIcon kind={item.badge} />
                                        <span className="recent-name">{item.name}</span>
                                      </span>
                                      <span className="recent-dir">
                                        {recentSort === "size" && item.sizeBytes !== undefined
                                          ? formatBytes(item.sizeBytes)
                                          : item.dir}
                                      </span>
                                    </button>
                                  </li>
                                ))}
                              </AnimatedList>
                            ) : (
                              <div className="welcome-empty-card">
                                <p>No recent files match "{recentFilter.trim()}".</p>
                              </div>
                            )
                          ) : (
                            <div className="welcome-empty-card">
                              <p>No recent files yet. Open a document to see it listed here.</p>
                            </div>
                          )}
                        </div>

                        <div className="welcome-section">
                          <div className="welcome-section-head">
                            <span className="welcome-section-label">Try a Sample</span>
                            {sampleFiles.length > 6 && (
                              <button
                                className="welcome-clear-btn"
                                type="button"
                                onClick={() => setShowAllSamples((v) => !v)}
                              >
                                {showAllSamples ? "Fewer" : `All (${sampleFiles.length})`}
                              </button>
                            )}
                          </div>
                          {sampleFiles.length > 0 ? (
                            <ul className="recent-list">
                              {featuredSamples.slice(0, showAllSamples ? undefined : 6).map((sample) => (
                                <li key={sample.path}>
                                  <button
                                    className="recent-item"
                                    type="button"
                                    onClick={() => void loadPath(sample.path)}
                                    title={sample.name}
                                  >
                                    <span className="recent-item-left">
                                      <FileKindIcon kind={fileBadgeFromDocKind(sample.kind, sample.name)} />
                                      <span className="recent-name">{sample.name}</span>
                                    </span>
                                    <span className="sample-size">{formatBytes(sample.sizeBytes)}</span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div className="welcome-empty-card">
                              <p>Sample files are not available in this directory.</p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {!tab.loading && !tab.error && doc && (() => {
                  const tabResp =
                    responsiveMap[tabResponsiveStorageKey(tab.id, tab.path)] ??
                    DEFAULT_RESPONSIVE_STATE;
                  const viewerNode = (
                    <>
                {doc.initial.kind === "json" && (
                  <Suspense fallback={<ViewerFallback label="Loading JSON viewer..." />}>
                    <JsonViewer key={doc.metadata.docId} docId={doc.metadata.docId} name={doc.metadata.fileName}
                      ref={handle => { jsonRefs.current[tab.id] = handle; }}
                      raw={doc.initial.raw} editable={tab.editMode} initialQuery={tab.searchQuery} notify={setToast}
                      onChange={(raw, keys, count, valid) => {
                        const headings = keys.map((text, i) => ({ level: 1, text, id: "json-" + i }));
                        const sizeBytes = new TextEncoder().encode(raw).length;
                        updateTab(tab.id, t => ({
                          ...t, isDirty: true, editVersion: t.editVersion + 1, saveStatus: "unsaved",
                          doc: {
                            metadata: { ...doc.metadata, headings, sizeBytes },
                            initial: { kind: "json", raw, count, invalid: !valid },
                          },
                        }));
                      }} />
                  </Suspense>
                )}

                {doc.initial.kind === "markdown" && (
                  <div className={`mode-stage ${tab.editMode ? "is-locked-stage" : ""}`} key={`md-${tab.editMode ? "edit" : "read"}`}>
                    {tab.editMode ? (
                      <Suspense fallback={<ViewerFallback label="Loading Markdown editor..." />}>
                        <MarkdownEditor
                          ref={(instance) => {
                            editorRefs.current[tab.id] = instance;
                          }}
                          docId={doc.metadata.docId}
                          initialMarkdown={doc.initial.rawMarkdown}
                          initialHtml={doc.initial.html}
                          onDirtyChange={getDirtyHandler(tab.id)}
                          onInspectorChange={isActive ? handleEditorInspectorChange : undefined}
                          onSavedContent={(nextMarkdown, nextHtml) => {
                            updateTab(tab.id, (t) =>
                              t.doc && t.doc.initial.kind === "markdown"
                                ? {
                                    ...t,
                                    doc: {
                                      ...t.doc,
                                      initial: {
                                        ...t.doc.initial,
                                        rawMarkdown: nextMarkdown,
                                        html: nextHtml,
                                      },
                                    },
                                  }
                                : t
                            );
                          }}
                        />
                      </Suspense>
                    ) : doc.initial.rawMarkdown.length === 0 ? (
                      <section className="state-stage">
                        <div className="empty-document">
                          <div className="empty-doc-icon" aria-hidden="true">
                            <FileEmptyIcon />
                          </div>
                          <h2>This Markdown file is empty</h2>
                          <p>Start typing to add content, headings, or notes.</p>
                          <button type="button" className="ink-pill-btn" onClick={toggleEdit}>
                            <span>Start Editing</span>
                            <span className="lime-arrow-badge" aria-hidden="true">
                              <ArrowRightIcon />
                            </span>
                          </button>
                        </div>
                      </section>
                    ) : (
                      <RichHtmlViewer
                        ref={(instance) => {
                          richNavRefs.current[tab.id] = instance;
                        }}
                        html={doc.initial.html}
                        variant="markdown"
                        searchQuery={tab.searchQuery}
                        zoomPercent={tab.zoomPercent}
                        articleRefOut={getProseRef(tab.id)}
                        onMatchStateChange={getMatchHandler(tab.id)}
                      />
                    )}
                  </div>
                )}

                {doc.initial.kind === "docx" && (
                  <div className={`mode-stage ${tab.editMode ? "is-locked-stage" : ""}`} key={`docx-${tab.editMode ? "edit" : "read"}`}>
                    {tab.editMode ? (
                      <Suspense
                        fallback={
                          <section className="state-stage">
                            <div className="doc-loading-card">
                              <div className="loading-header">
                                <div className="spinner-ring" aria-hidden="true" />
                                <div className="loading-copy">
                                  <strong>Loading editor...</strong>
                                  <p>Preparing rich text workspace.</p>
                                </div>
                              </div>
                            </div>
                          </section>
                        }
                      >
                        <TiptapEditor
                          ref={(instance) => {
                            editorRefs.current[tab.id] = instance;
                          }}
                          docId={doc.metadata.docId}
                          initialHtml={doc.initial.html}
                          saveMode="docx"
                          onDirtyChange={getDirtyHandler(tab.id)}
                          onInspectorChange={isActive ? handleEditorInspectorChange : undefined}
                          onSavedHtml={(nextHtml) => {
                            updateTab(tab.id, (t) =>
                              t.doc && t.doc.initial.kind === "docx"
                                ? {
                                    ...t,
                                    doc: {
                                      ...t.doc,
                                      initial: {
                                        ...t.doc.initial,
                                        html: nextHtml,
                                      },
                                    },
                                  }
                                : t
                            );
                          }}
                          onExit={toggleEdit}
                        />
                      </Suspense>
                    ) : (
                      <RichHtmlViewer
                        ref={(instance) => {
                          richNavRefs.current[tab.id] = instance;
                        }}
                        html={doc.initial.html}
                        variant="docx"
                        searchQuery={tab.searchQuery}
                        zoomPercent={tab.zoomPercent}
                        articleRefOut={getProseRef(tab.id)}
                        onMatchStateChange={getMatchHandler(tab.id)}
                      />
                    )}
                  </div>
                )}

                {doc.initial.kind === "tabular" && (
                  (doc.metadata.kind === "csv" || doc.metadata.kind === "tsv") &&
                  doc.metadata.sizeBytes === 0 &&
                  !tab.editMode ? (
                    <section className="state-stage">
                      <div className="empty-document">
                        <div className="empty-doc-icon" aria-hidden="true">
                          <FileEmptyIcon />
                        </div>
                        <h2>This {doc.metadata.kind.toUpperCase()} file is empty</h2>
                        <p>Switch to Edit mode to add columns and rows.</p>
                        <button type="button" className="ink-pill-btn" onClick={toggleEdit}>
                          <span>Start Editing</span>
                          <span className="lime-arrow-badge" aria-hidden="true">
                            <ArrowRightIcon />
                          </span>
                        </button>
                      </div>
                    </section>
                  ) : (
                    <Suspense fallback={<ViewerFallback label="Loading spreadsheet..." />}>
                      {doc.metadata.fileName.toLowerCase().endsWith(".xlsx") ? (
                        <OfficeKitXlsxViewer
                          ref={(instance) => {
                            tabularRefs.current[tab.id] = instance;
                          }}
                          docId={doc.metadata.docId}
                          fileName={doc.metadata.fileName}
                          sheets={doc.initial.sheets}
                          zoomPercent={tab.zoomPercent}
                          onMatchStateChange={getMatchHandler(tab.id)}
                          activeSheetIndex={tab.activeSheetIndex}
                          onSelectSheet={(index) =>
                            updateTab(tab.id, (t) => ({ ...t, activeSheetIndex: index }))
                          }
                          searchQuery={tab.searchQuery}
                          editMode={tab.editMode}
                          isActive={isActive}
                          isDark={
                            themeSettings.themeMode === "dark" ||
                            (themeSettings.themeMode === "auto" && systemPrefersDark)
                          }
                          onDirtyChange={getDirtyHandler(tab.id)}
                          onScrollTopChange={(top) => {
                            const nextScrolled = top > 4;
                            if (tab.scrolled !== nextScrolled) {
                              updateTab(tab.id, (t) => ({ ...t, scrolled: nextScrolled }));
                            }
                          }}
                        />
                      ) : (
                        <TabularViewer
                          ref={(instance) => {
                            tabularRefs.current[tab.id] = instance;
                          }}
                          docId={doc.metadata.docId}
                          docKind={doc.metadata.kind}
                          sheets={doc.initial.sheets}
                          zoomPercent={tab.zoomPercent}
                          onMatchStateChange={getMatchHandler(tab.id)}
                          activeSheetIndex={tab.activeSheetIndex}
                          sheetOrder={tab.sheetOrder}
                          onSheetOrderChange={(nextOrder) =>
                            updateTab(tab.id, (t) => ({ ...t, sheetOrder: nextOrder }))
                          }
                          onSelectSheet={(index) =>
                            updateTab(tab.id, (t) => ({ ...t, activeSheetIndex: index }))
                          }
                          searchQuery={tab.searchQuery}
                          editMode={tab.editMode}
                          isActive={isActive}
                          onDirtyChange={getDirtyHandler(tab.id)}
                          onScrollTopChange={(top) => {
                            const nextScrolled = top > 4;
                            if (tab.scrolled !== nextScrolled) {
                              updateTab(tab.id, (t) => ({ ...t, scrolled: nextScrolled }));
                            }
                          }}
                        />
                      )}
                    </Suspense>
                  )
                )}

                {doc.initial.kind === "pdf" && (
                  <Suspense fallback={<ViewerFallback label="Loading PDF viewer..." />}>
                    <PdfViewer
                      ref={(instance) => {
                        pdfRefs.current[tab.id] = instance;
                      }}
                      docId={doc.metadata.docId}
                      streamUrl={doc.initial.streamUrl}
                      editMode={tab.editMode}
                      isActive={isActive}
                      searchQuery={tab.searchQuery}
                      responsiveWidth={resolveTargetWidth(tabResp)}
                      onDirtyChange={getDirtyHandler(tab.id)}
                      onMatchStateChange={getMatchHandler(tab.id)}
                      onMetaChange={getPdfMetaHandler(tab.id)}
                      onAnnotationsChange={(anns) => {
                        setAnnotationsByTab((prev) =>
                          prev[tab.id] === anns ? prev : { ...prev, [tab.id]: anns }
                        );
                      }}
                      onOpenESign={() => setEsignOpen(true)}
                    />
                  </Suspense>
                )}

                {doc.initial.kind === "pptx" && (
                  <Suspense fallback={<ViewerFallback label="Loading presentation..." />}>
                    <PptxViewer
                      ref={(instance) => {
                        pptxRefs.current[tab.id] = instance;
                      }}
                      docId={doc.metadata.docId}
                      initialSlides={doc.initial.slides}
                      aspectRatio={doc.initial.aspectRatio}
                      editMode={tab.editMode}
                      isActive={isActive}
                      searchQuery={tab.searchQuery}
                      onDirtyChange={getDirtyHandler(tab.id)}
                      onMatchStateChange={getMatchHandler(tab.id)}
                      onMetaChange={getPptxMetaHandler(tab.id)}
                    />
                  </Suspense>
                )}

                {doc.initial.kind === "image" && (
                  <Suspense fallback={<ViewerFallback label="Loading image viewer..." />}>
                    <ImageViewer
                      ref={(instance) => {
                        imageRefs.current[tab.id] = instance;
                      }}
                      docId={doc.metadata.docId}
                      streamUrl={doc.initial.streamUrl}
                      mimeType={doc.initial.mimeType}
                      width={doc.initial.width}
                      height={doc.initial.height}
                      formatLabel={doc.initial.formatLabel}
                      sizeBytes={doc.metadata.sizeBytes}
                      editMode={tab.editMode}
                      isActive={isActive}
                      onDirtyChange={getDirtyHandler(tab.id)}
                      onMetaChange={getImageMetaHandler(tab.id)}
                    />
                  </Suspense>
                )}

                {doc.initial.kind === "zip" && (
                  <Suspense fallback={<ViewerFallback label="Loading archive..." />}>
                    <ZipViewer
                      archive={doc.initial.archive}
                      searchQuery={tab.searchQuery}
                      onOpenExtractedFile={(tempPath) => void loadPath(tempPath)}
                      onNotify={(msg) => setToast(msg)}
                    />
                  </Suspense>
                )}
                    </>
                  );
                  return (
                    <ResponsivePreviewShell
                      state={tabResp}
                      onCustomWidthChange={(width) =>
                        updateResponsiveForTab(tab.id, tab.path, (prev) => ({
                          ...prev,
                          preset: "custom",
                          customWidth: width,
                        }))
                      }
                      onRotate={() =>
                        updateResponsiveForTab(tab.id, tab.path, toggleResponsiveOrientation)
                      }
                      onResetFit={() =>
                        updateResponsiveForTab(tab.id, tab.path, (prev) => ({
                          ...prev,
                          preset: "fit",
                        }))
                      }
                    >
                      {viewerNode}
                    </ResponsivePreviewShell>
                  );
                })()}
              </div>
            );
          })}
        </div>

        <SettingsDrawer
          open={settingsOpen}
          settings={themeSettings}
          focusMode={focusMode}
          onToggleFocusMode={toggleFocusMode}
          onChange={setThemeSettings}
          onClose={() => setSettingsOpen(false)}
          onCopyStyledHtml={handleCopyStyledHtml}
          onOpenAi={toggleChat}
          onOpenConnectAi={() => {
            setConnectAiGroupScope(null);
            setConnectAiScopeMode(activeDoc && effectiveActiveTab.path ? "file" : "all");
            setConnectAiOpen(true);
          }}
          onOpenAbout={() => {
            setAboutTab("overview");
            setAboutOpen(true);
          }}
          onOpenShortcuts={() => setShortcutsOpen(true)}
          canExportHtml={canExportHtml}
        />

        <LazyPanel open={toolsOpen}>
          <ToolsDrawer
            open={toolsOpen}
            initialToolId={toolsInitialId}
            onClearInitialTool={() => setToolsInitialId(null)}
            onClose={() => setToolsOpen(false)}
            activeDocId={activeDoc?.metadata.docId ?? null}
            activeDocKind={activeDoc?.metadata.kind ?? null}
            activeFileName={activeDoc?.metadata.fileName ?? null}
            activeFilePath={effectiveActiveTab.path}
            getContextText={getContextText}
            onPdfCitation={(path, page, snippet) => {
              setToolsOpen(false);
              setCanvasMode(false);
              setPendingCitation({ path, page, snippet });
              void loadPath(path);
            }}
            onOpenExportModal={() => {
              setToolsOpen(false);
              runAction("export");
            }}
            onPrintPdf={() => {
              setToolsOpen(false);
              runAction("print");
            }}
            onOpenESign={() => setEsignOpen(true)}
            onNotify={(msg) => setToast(msg)}
          />
        </LazyPanel>

        {showStatsBar && (
          <footer className="doc-stats-bar" aria-label="Document status and statistics">
            <div className="doc-stats-left">
              <button
                type="button"
                className="stats-action-btn"
                onClick={() => runAction("command-palette")}
                title="Open Command Palette (Cmd+K)"
              >
                <CommandIcon />
                <span>Commands</span>
                <kbd className="stats-kbd">Cmd+K</kbd>
              </button>
              <button
                type="button"
                className="stats-action-btn"
                onClick={() => runAction("global-search")}
                title="Search across open tabs or folder (Cmd+Shift+F)"
              >
                <SearchIcon />
                <span>Search Files</span>
              </button>
            </div>
            <div className="doc-stats-right" role="status">
              {docStatsItems.map((item, idx) => (
                <span key={idx} className="doc-stats-item">
                  {idx > 0 && (
                    <span className="doc-stats-sep" aria-hidden="true">
                      ·
                    </span>
                  )}
                  <span>{item}</span>
                </span>
              ))}
            </div>
          </footer>
        )}
      </section>

      {!focusMode && (
        <RightInspector
          mode={inspectorMode}
          width={inspectorWidth}
          activeTab={inspectorTab}
          overlay={inspectorOverlay}
          onModeChange={setInspectorMode}
          onWidthChange={setInspectorWidth}
          onTabChange={setInspectorTab}
          doc={activeDoc}
          filePath={effectiveActiveTab.path}
          editMode={effectiveActiveTab.editMode}
          zoomPercent={effectiveActiveTab.zoomPercent}
          pdfPageCount={effectiveActiveTab.pdfMeta?.pageCount}
          pdfPageNum={effectiveActiveTab.pdfMeta?.pageNum}
          pptxTitles={effectiveActiveTab.pptxMeta?.titles}
          pptxSlideIndex={effectiveActiveTab.pptxMeta?.slideIndex}
          imageWidth={effectiveActiveTab.imageMeta?.width ?? (activeDoc?.initial.kind === "image" ? activeDoc.initial.width ?? undefined : undefined)}
          imageHeight={effectiveActiveTab.imageMeta?.height ?? (activeDoc?.initial.kind === "image" ? activeDoc.initial.height ?? undefined : undefined)}
          headings={headings}
          activeHeadingId={activeHeadingId}
          sheets={sheets}
          activeSheetIndex={effectiveActiveTab.activeSheetIndex}
          onJumpHeading={handleSelectHeading}
          onJumpPdfPage={(page) => pdfRefs.current[currentTabId]?.jumpToPage(page)}
          onJumpPptxSlide={(slide1Based) => pptxRefs.current[currentTabId]?.jumpToSlide(slide1Based)}
          onSelectSheet={(idx) =>
            updateTab(currentTabId, (t) => ({ ...t, activeSheetIndex: idx }))
          }
          pinned={isFilePinned(workspaceGroups, effectiveActiveTab.path)}
          tags={getFileTags(workspaceGroups, effectiveActiveTab.path)}
          aiModelEnabled={aiModelEnabled}
          onTogglePin={() => {
            if (!effectiveActiveTab.path) return;
            setWorkspaceGroups((prev) => togglePinFile(prev, effectiveActiveTab.path!));
          }}
          onAddTag={(tag) => {
            if (!effectiveActiveTab.path) return;
            setWorkspaceGroups((prev) => addFileTag(prev, effectiveActiveTab.path!, tag));
          }}
          onRemoveTag={(tag) => {
            if (!effectiveActiveTab.path) return;
            setWorkspaceGroups((prev) => removeFileTag(prev, effectiveActiveTab.path!, tag));
          }}
          onSummarizeWithAi={(prompt) => {
            openChatWithPrompt(prompt);
          }}
          onNotify={(msg) => setToast(msg)}
          annotations={activeAnnotations}
          annotationFilter={annotationFilter}
          onAnnotationFilterChange={setAnnotationFilter}
          onJumpAnnotation={handleJumpToAnnotation}
          onDeleteAnnotation={handleDeleteAnnotation}
          onExportAnnotations={(format) => void handleExportAnnotations(format)}
          onTriggerImportAnnotations={() => annotationImportRef.current?.click()}
          chatActiveId={activePane === "secondary" && effectiveSplitTab ? effectiveSplitTab.id : currentTabId}
          chatTabs={tabs.flatMap((tab) => {
            const doc = tab.doc;
            if (!doc || tab.loading || doc.initial.kind === "image") return [];
            const { id } = tab;
            return [{
              id, docId: doc.metadata.docId, name: doc.metadata.fileName, path: tab.path,
              version: [tab.editVersion, tab.saveStatus, tab.pdfMeta?.pageCount].join("/"),
              read: (signal: AbortSignal) => readChatSource(doc, scrollRefs.current[id],
                pdfRefs.current[id], pptxRefs.current[id], signal),
            }];
          })}
          canvasIds={canvasCardItems.map((card) => card.tabId)}
          onCitation={followCitation}
          aiPrefillPrompt={aiPrefillPrompt}
          onClearAiPrefill={() => setAiPrefillPrompt(null)}
          aiGroupFilterPaths={aiGroupFilter?.paths ?? null}
          aiGroupFilterName={aiGroupFilter?.name ?? null}
          onClearAiGroupFilter={() => setAiGroupFilter(null)}
          onAiEnabledChange={setAiModelEnabled}
          editorState={editorInspectorState}
          editorActions={editorInspectorActions}
        />
      )}

      <CommandPalette
        open={paletteOpen}
        mode={paletteMode}
        items={paletteItems}
        onClose={() => setPaletteOpen(false)}
        onSwitchMode={setPaletteMode}
      />

      <LazyPanel open={globalSearchOpen}>
        <GlobalSearchModal
          open={globalSearchOpen}
          onClose={() => setGlobalSearchOpen(false)}
          defaultFolderPath={defaultSearchFolder}
          onSelectHit={handleSelectSearchHit}
        />
      </LazyPanel>

      <LazyPanel open={exportModalOpen}>
        <ExportModal
          open={exportModalOpen}
          onClose={() => setExportModalOpen(false)}
          docId={activeDoc?.metadata.docId ?? null}
          docKind={activeDoc?.metadata.kind ?? null}
          fileName={activeDoc?.metadata.fileName ?? null}
          filePath={effectiveActiveTab.path}
          initialMode={exportModalMode}
          initialGroupId={exportModalGroupId}
          openFiles={batchExportOpenFiles}
          groups={workspaceGroups.groups}
          onExportHtml={exportActiveDocumentHtml}
          onPrintPdf={() => runAction("print")}
          onSuccess={announceSave}
          onNotify={(msg) => setToast(msg)}
        />
      </LazyPanel>

      <FileHoverCard data={hoverCard} />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <SelectionActionBar
        containerRef={tabPanelsRef}
        enabled={Boolean(activeDoc) && !effectiveActiveTab.editMode && !canvasMode}
        docKind={activeDoc?.metadata.kind ?? null}
        fileName={activeDoc?.metadata.fileName ?? "document"}
        filePath={effectiveActiveTab.path}
        activePageNum={effectiveActiveTab.pdfMeta?.pageNum}
        activeHeading={
          headings.find((h) => h.id === activeHeadingId)?.text ?? null
        }
        onHighlight={handleSelectionHighlight}
        onComment={handleSelectionComment}
        onEdit={
          activeDoc?.initial.kind === "markdown" || activeDoc?.initial.kind === "docx"
            ? toggleEdit
            : undefined
        }
        onCrop={
          activeDoc?.initial.kind === "pdf" || activeDoc?.initial.kind === "image"
            ? () => {
                if (!effectiveActiveTab.editMode) toggleEdit();
                setToast("Edit mode opened for cropping.");
              }
            : undefined
        }
        onAskAi={openChatWithPrompt}
        onConnectAi={() => {
          setConnectAiGroupScope(null);
          setConnectAiScopeMode(effectiveActiveTab.path ? "file" : "all");
          setConnectAiOpen(true);
        }}
        onNotify={(msg) => setToast(msg)}
      />

      {activeDoc?.initial.kind === "pdf" && (
        <LazyPanel open={esignOpen}>
          <PdfESignModal
            open={esignOpen}
            fileName={activeDoc.metadata.fileName}
            filePath={effectiveActiveTab.path}
            loadPdfBytes={() => {
              const handle = pdfRefs.current[currentTabId];
              if (!handle) return Promise.reject(new Error("PDF viewer is not ready."));
              return handle.getBytes();
            }}
            onClose={() => setEsignOpen(false)}
            onSuccess={(msg) => setToast(msg)}
          />
        </LazyPanel>
      )}

      <LazyPanel open={connectAiOpen}>
        <ConnectAiModal
          open={connectAiOpen}
          onClose={() => setConnectAiOpen(false)}
          activeFileName={activeDoc?.metadata.fileName ?? null}
          activeFilePath={effectiveActiveTab.path}
          groupScope={connectAiGroupScope}
          initialScopeMode={connectAiScopeMode}
          onOpenChat={() => setAiOpen(true)}
          onNotify={(msg) => setToast(msg)}
        />
      </LazyPanel>

      <LazyPanel open={aboutOpen}>
        <AboutModal
          open={aboutOpen}
          initialTab={aboutTab}
          onClose={() => setAboutOpen(false)}
        />
      </LazyPanel>

      <ConfirmCloseModal
        fileName={pendingCloseTab ? tabDisplayTitle(pendingCloseTab) : null}
        saving={saving}
        onCancel={() => {
          closingWindowRef.current = false;
          setPendingCloseTabId(null);
        }}
        onDiscard={() => {
          if (pendingCloseTabId) performCloseTab(pendingCloseTabId);
        }}
        onSaveAndClose={() => {
          if (!pendingCloseTabId) return;
          void handleSave(false, pendingCloseTabId).then((ok) => {
            if (ok) performCloseTab(pendingCloseTabId);
          });
        }}
      />

      {isDragging && !canvasMode && (
        <div className={`drop-overlay-layer zone-${fileDropZone}`} aria-hidden="true">
          {fileDropZone === "left" || fileDropZone === "right" ? (
            <>
              <div className={`file-drop-pane is-left ${fileDropZone === "left" ? "is-over" : ""}`}>
                <div className="drop-overlay-badge">Drop to open in Left Pane</div>
              </div>
              <div className={`file-drop-pane is-right ${fileDropZone === "right" ? "is-over" : ""}`}>
                <div className="drop-overlay-badge">Drop to open in Right Pane</div>
              </div>
            </>
          ) : fileDropZone === "split-edge" ? (
            <div className="file-drop-pane is-split-edge is-over">
              <div className="drop-overlay-badge">Drop to open in Split View</div>
            </div>
          ) : fileDropZone === "tabs" ? (
            <div className="file-drop-tabs-banner">
              <div className="drop-overlay-badge">Drop to open in new tabs</div>
            </div>
          ) : (
            activeDoc && (
              <div className="drop-overlay">
                <div className="drop-overlay-badge">Drop to open in Folio</div>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
