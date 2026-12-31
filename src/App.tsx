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
} from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { AiDrawer } from "./components/AiDrawer";
import { ConfirmCloseModal } from "./components/ConfirmCloseModal";
import {
  AlertIcon,
  CloseIcon,
  FolioMark,
  HomeTabIcon,
  KindBadge,
  PlusIcon,
  ThemeModeIcon,
} from "./components/Icons";
import { JumpPopover } from "./components/JumpPopover";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { ShortcutsModal } from "./components/ShortcutsModal";
import { SplitSidebar } from "./components/SplitSidebar";
import { buildInlineStyledHtml, copyStyledHtml } from "./lib/exportHtml";
import {
  describeOpenError,
  fileBadgeFromDocKind,
  fileBadgeFromPath,
  formatBytes,
  formatError,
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
} from "./lib/ipc";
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
import { ImageViewer } from "./viewers/ImageViewer";
import { MarkdownEditor } from "./viewers/MarkdownEditor";
import { PdfViewer } from "./viewers/PdfViewer";
import { PptxViewer } from "./viewers/PptxViewer";
import { RichHtmlViewer } from "./viewers/RichHtmlViewer";
import { TabularViewer } from "./viewers/TabularViewer";

// Lazy-loaded so Tiptap adds zero bytes to initial cold-start JS execution.
const TiptapEditor = lazy(() => import("./viewers/TiptapEditor"));

const RECENT_FILES_KEY = "folio.recentFiles";
const MAX_RECENT_FILES = 8;

const SUPPORTED_EXTENSIONS = [
  "md",
  "mdx",
  "markdown",
  "csv",
  "tsv",
  "xls",
  "xlsx",
  "xlsm",
  "ods",
  "docx",
  "pdf",
  "pptx",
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

const FORMAT_GROUPS = [
  { badge: "MD" as const, label: "Markdown", exts: ".md, .mdx" },
  { badge: "DOCX" as const, label: "Word", exts: ".docx" },
  { badge: "PDF" as const, label: "PDF", exts: ".pdf" },
  { badge: "XLSX" as const, label: "Spreadsheets", exts: ".csv, .tsv, .xlsx, .xls, .ods" },
  { badge: "PPTX" as const, label: "Presentations", exts: ".pptx" },
  { badge: "IMG" as const, label: "Images", exts: ".png, .jpg, .webp, .gif, .svg" },
] as const;

interface FolioTab {
  id: string;
  path: string | null;
  doc: OpenDocumentResponse | null;
  loading: boolean;
  loadingPath: string | null;
  error: FriendlyError | null;
  errorPath: string | null;
  activeSheetIndex: number;
  editMode: boolean;
  isDirty: boolean;
  diskChanged: boolean;
  searchQuery: string;
  matchState: SearchMatchState;
  zoomPercent: number;
  scrolled: boolean;
}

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

function splitDisplayPath(fullPath: string): { name: string; dir: string } {
  const sepIdx = Math.max(fullPath.lastIndexOf("/"), fullPath.lastIndexOf("\\"));
  const name = sepIdx >= 0 ? fullPath.slice(sepIdx + 1) : fullPath;
  let dir = sepIdx > 0 ? fullPath.slice(0, sepIdx) : sepIdx === 0 ? "/" : "";
  dir = dir.replace(/^\/Users\/[^/]+/, "~").replace(/^\/home\/[^/]+/, "~");
  return { name, dir };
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

function shortcutAction(e: KeyboardEvent): string | undefined {
  const key = e.key.toLowerCase();
  if (key === "tab" && e.ctrlKey) return e.shiftKey ? "previous-tab" : "next-tab";
  if (e.shiftKey) {
    return ({
      w: "close-window", s: "save-as", g: "find-previous", d: "appearance",
      "[": "previous-tab", "{": "previous-tab", "]": "next-tab", "}": "next-tab",
      "+": "zoom-in", "=": "zoom-in",
    } as Record<string, string>)[key];
  }
  return ({
    t: "new-tab", w: "close-tab", o: "open-file", s: "save", p: "print",
    f: "find", g: "find-next", e: "toggle-edit", b: "toggle-sidebar",
    "=": "zoom-in", "+": "zoom-in", "-": "zoom-out", "0": "actual-size",
    ",": "settings", "/": "shortcuts",
  } as Record<string, string>)[key];
}

export default function App() {
  const [tabs, renderTabs] = useState<FolioTab[]>(() => [createWelcomeTab()]);
  const [activeTabId, renderActiveTabId] = useState(tabs[0].id);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [recentFiles, setRecentFiles] = useState<string[]>(() => loadRecentFiles());
  const [sampleFiles, setSampleFiles] = useState<SampleFileInfo[]>([]);
  const [showAllSamples, setShowAllSamples] = useState(false);
  const [themeSettings, setThemeSettings] = useState<UserThemeSettings>(() => loadThemeSettings());
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => getSystemPrefersDark());
  const [pendingCloseTabId, setPendingCloseTabId] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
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
  const scrollRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const tabsRef = useRef<FolioTab[]>(tabs);
  const activeTabIdRef = useRef<string>(activeTabId);
  const liveTabIdsRef = useRef(new Set(tabs.map((tab) => tab.id)));
  const closingWindowRef = useRef(false);
  const savingRef = useRef(false);
  const pickingRef = useRef(false);
  const htmlDragDepth = useRef(0);
  const mountedRef = useRef(true);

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

    void listSampleFiles()
      .then((items) => {
        if (mountedRef.current) setSampleFiles(items);
      })
      .catch(() => {
        // Ignore when running outside Tauri.
      });

    return () => {
      mountedRef.current = false;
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
    delete scrollRefs.current[tabId];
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
        fn = (dirty: boolean) =>
          updateTab(tabId, (t) => (t.isDirty === dirty ? t : { ...t, isDirty: dirty }));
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

  const openWelcomeTab = useCallback(() => {
    const next = createWelcomeTab();
    setTabs((prev) => [...prev, next]);
    setActiveTabId(next.id);
    setJumpOpen(false);
    setShowSearch(false);
  }, [setTabs, setActiveTabId]);

  const loadPath = useCallback(
    async (path: string, opts?: { forceReload?: boolean; targetTabId?: string }) => {
      const forceReload = Boolean(opts?.forceReload);
      setBannerError(null);

      // Focus existing tab if this file is already open and we are not forcing reload.
      if (!forceReload && !opts?.targetTabId) {
        const existing = tabsRef.current.find((t) => t.path === path && (t.doc || t.loading));
        if (existing) {
          setActiveTabId(existing.id);
          return;
        }
      }

      const active = tabsRef.current.find((t) => t.id === activeTabIdRef.current);
      const target = opts?.targetTabId
        ? tabsRef.current.find((t) => t.id === opts.targetTabId)
        : active && !active.path && !active.doc && !active.loading && !active.error
          ? active
          : undefined;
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
        searchQuery: "",
        matchState: { currentMatch: 0, totalMatches: 0 },
        activeSheetIndex: 0,
        scrolled: false,
        editMode: forceReload && Boolean(target?.editMode),
      };
      const targetId = loadingTab.id;
      const prevDocIdToClose = target?.doc?.metadata.docId;
      if (target) updateTab(targetId, () => loadingTab);
      else setTabs((prev) => [...prev, loadingTab]);
      // Activate in request order. A slower open must not steal focus back.
      if (!forceReload || active?.id === targetId) setActiveTabId(targetId);
      setJumpOpen(false);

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
                  loading: false,
                  loadingPath: null,
                  error: null,
                  errorPath: null,
                  activeSheetIndex: 0,
                  isDirty: false,
                  diskChanged: false,
                  zoomPercent: forceReload ? t.zoomPercent : 100,
                }
              : t
          )
        );
        setRecentFiles((prev) => {
          const updated = [path, ...prev.filter((p) => p !== path)].slice(0, MAX_RECENT_FILES);
          saveRecentFiles(updated);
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
      if (activeTabIdRef.current === tabId) {
        setActiveTabId(remaining[Math.min(index, remaining.length - 1)].id);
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

  const handleSave = useCallback(
    async (saveAs = false, tabIdOverride?: string): Promise<boolean> => {
      const targetId = tabIdOverride ?? activeTabIdRef.current;
      const tab = tabsRef.current.find((t) => t.id === targetId);
      if (!tab?.doc || tab.loading || savingRef.current) return false;

      const handle = getSaveHandle(tab);
      if (!handle) {
        if (!tab.editMode) {
          setToast("Switch to Edit mode (Cmd+E) to save edits.");
        }
        return false;
      }

      savingRef.current = true;
      setSaving(true);
      setBannerError(null);
      try {
        let saveAsPath: string | undefined;
        if (saveAs) {
          const cfg = saveDialogConfig(tab.doc.metadata.kind, tab.path);
          const chosen = await promptSaveAs(cfg);
          if (!chosen) return false;
          saveAsPath = chosen;
        }
        const res = await handle.save(saveAsPath);
        if (res) {
          updateTab(tab.id, (t) => ({ ...t, isDirty: false, diskChanged: false }));
          // A rewrite invalidates CSV offsets, workbook caches and DOCX HTML.
          // Save As also needs a fresh session rooted at the chosen destination.
          if (saveAsPath || tab.doc.initial.kind === "tabular" || tab.doc.initial.kind === "docx") {
            await loadPath(res.savedPath, { targetTabId: tab.id, forceReload: true });
          }
          announceSave(res);
          return true;
        }
        return false;
      } catch (err) {
        setBannerError(formatError(err));
        return false;
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [getSaveHandle, updateTab, announceSave, loadPath]
  );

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
  }, []);

  const cycleTheme = useCallback(() => {
    setThemeSettings((prev) => {
      const nextMode = cycleThemeMode(prev.themeMode);
      setToast(`Theme: ${themeModeLabel(nextMode)}`);
      return { ...prev, themeMode: nextMode };
    });
  }, []);

  const getContextText = useCallback(() => {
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
    setShowSearch(true);
    searchInputRef.current?.focus();
    searchInputRef.current?.select();
  };

  const dismissFind = useCallback(() => {
    setShowSearch(false);
    updateTab(activeTabIdRef.current, (tab) => ({
      ...tab, searchQuery: "", matchState: { currentMatch: 0, totalMatches: 0 },
    }));
  }, [updateTab]);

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
      setToast("Save your changes before switching to Read mode.");
      return;
    }
    updateTab(tab.id, (t) => ({ ...t, editMode: !t.editMode }));
  };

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

  // Keep the native listeners installed while React state changes.
  const runAction = useEffectEvent((action: string) => {
    if (pendingCloseTabId || (shortcutsOpen && !action.endsWith("shortcuts"))) return;
    const id = activeTabIdRef.current;
    const list = tabsRef.current;
    switch (action) {
      case "new-tab": openWelcomeTab(); break;
      case "open-file": void pickFile(); break;
      case "save": case "save-as": void handleSave(action === "save-as"); break;
      case "close-tab": requestCloseTab(id); break;
      case "close-window": case "quit": closeWindow(); break;
      case "print":
        if (activeDoc) void Promise.resolve(window.print()).catch((err) => setBannerError(formatError(err)));
        break;
      case "export-html": {
        const prose = proseRefs.current[id] ?? scrollRefs.current[id]?.querySelector<HTMLElement>(
          ".md-preview-col article, .ProseMirror"
        );
        if (!prose) {
          setToast("Open a Markdown or Word document to export HTML.");
          break;
        }
        const html = '<!doctype html><meta charset="utf-8">' + buildInlineStyledHtml(prose);
        void exportHtml(html).then((res) => {
          if (res) announceSave(res);
        }).catch((err) => setBannerError(formatError(err)));
        break;
      }
      case "settings": setAiOpen(false); setSettingsOpen(true); break;
      case "find": showFind(); break;
      case "find-next": case "find-previous":
        if (!showSearch || !effectiveActiveTab.searchQuery) showFind();
        else navigateMatch(action === "find-previous");
        break;
      case "toggle-edit": toggleEdit(); break;
      case "toggle-sidebar": setSidebarOpen((v) => !v); break;
      case "zoom-in": handleZoom("in"); break;
      case "zoom-out": handleZoom("out"); break;
      case "actual-size": handleZoom("reset"); break;
      case "appearance": cycleTheme(); break;
      case "shortcuts": case "help-shortcuts": setShortcutsOpen((v) => !v); break;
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

    register(
      getCurrentWindow().onDragDropEvent((ev) => {
        if (cancelled) return;
        if (ev.payload.type === "enter" || ev.payload.type === "over") {
          setIsDragging(true);
        } else if (ev.payload.type === "leave") {
          setIsDragging(false);
        } else if (ev.payload.type === "drop") {
          setIsDragging(false);
          const dropped = ev.payload.paths;
          if (!dropped.length) return;
          const supported = dropped.filter(isSupportedFile);
          if (supported.length > 0) {
            openMany(supported);
          } else {
            const { name } = splitDisplayPath(dropped[dropped.length - 1]);
            setBannerError(
              `Unsupported file type: ${name}. Supported formats: Markdown, Word (.docx), PDF, Spreadsheets, PPTX, and Images.`
            );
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

  const handleHtmlDragEnter = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    htmlDragDepth.current += 1;
    setIsDragging(true);
  }, []);

  const handleHtmlDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
    setIsDragging(true);
  }, []);

  const handleHtmlDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    htmlDragDepth.current = Math.max(0, htmlDragDepth.current - 1);
    if (htmlDragDepth.current === 0) {
      setIsDragging(false);
    }
  }, []);

  const handleHtmlDrop = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    htmlDragDepth.current = 0;
    setIsDragging(false);
  }, []);

  // Complete keyboard navigation & Quick Look Space-bar.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const editable = isEditableElement(e.target);
      const active =
        tabsRef.current.find((t) => t.id === activeTabIdRef.current) ?? tabsRef.current[0];

      // Allow modals to handle Escape themselves via capture listeners.
      if (pendingCloseTabId || shortcutsOpen) return;

      if (mod && !e.altKey) {
        const action = shortcutAction(e);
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

      if (mod && e.altKey && key === "g" && active?.doc) {
        e.preventDefault();
        setJumpOpen((v) => !v);
      } else if (mod && e.key === "\\") {
        e.preventDefault();
        toggleFormatSidebar();
      } else if (mod && key === "j") {
        e.preventDefault();
        setSettingsOpen(false);
        setAiOpen((v) => !v);
      } else if ((mod && e.key === "/") || (!mod && !e.altKey && e.key === "?" && !editable)) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (e.key === "Escape") {
        dismissFind();
        setJumpOpen(false);
        setSettingsOpen(false);
        setAiOpen(false);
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
    dismissFind,
    setActiveTabId,
    toggleFormatSidebar,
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
    const prose = proseRefs.current[currentTabId];
    const target = prose?.querySelector(`#${CSS.escape(id)}`) ?? document.getElementById(id);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const isDocScrolled = effectiveActiveTab.scrolled;

  return (
    <div
      className={`window-frame ${sidebarOpen ? "" : "sidebar-collapsed"} ${isDragging ? "is-dragging" : ""}`}
      onDragEnter={handleHtmlDragEnter}
      onDragOver={handleHtmlDragOver}
      onDragLeave={handleHtmlDragLeave}
      onDrop={handleHtmlDrop}
    >
      <SplitSidebar open={sidebarOpen}>
        {headings.length > 0 && (
          <>
            <div className="sidebar-section-label">Outline</div>
            {headings.map((h) => (
              <a
                key={h.id}
                className="sidebar-item"
                href={`#${h.id}`}
                style={{ paddingLeft: `${(h.level - 1) * 12 + 10}px` }}
                onClick={(e) => {
                  e.preventDefault();
                  handleSelectHeading(h.id);
                }}
              >
                {h.text}
              </a>
            ))}
          </>
        )}

        {sheets.length > 0 && (
          <>
            <div className="sidebar-section-label">Sheets</div>
            {sheets.map((s) => (
              <button
                key={s.index}
                type="button"
                className={`sidebar-item ${s.index === effectiveActiveTab.activeSheetIndex ? "active" : ""}`}
                onClick={() =>
                  updateTab(currentTabId, (t) => ({ ...t, activeSheetIndex: s.index }))
                }
              >
                {s.name}
                {s.hidden ? " (hidden)" : ""}
              </button>
            ))}
          </>
        )}

        {headings.length === 0 && sheets.length === 0 && (
          <div className="sidebar-empty">
            <div className="sidebar-section-label">Workspace</div>
            <p className="sidebar-hint">
              {activeDoc
                ? `${activeDoc.metadata.fileName} (${formatBytes(activeDoc.metadata.sizeBytes)})`
                : `${tabs.length} open ${tabs.length === 1 ? "tab" : "tabs"}. Open any Markdown, Word, PDF, Spreadsheet, PPTX, or Image file.`}
            </p>
            <div className="sidebar-open-tabs">
              <div className="sidebar-section-label">Open Tabs</div>
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`sidebar-item ${tab.id === currentTabId ? "active" : ""}`}
                  onClick={() => setActiveTabId(tab.id)}
                >
                  <span className="sidebar-tab-title">{tabDisplayTitle(tab)}</span>
                  {tab.isDirty && <span className="dirty-dot" title="Unsaved changes" />}
                </button>
              ))}
            </div>
          </div>
        )}
      </SplitSidebar>

      <section className={`content-column ${isDocScrolled ? "scrolled" : ""}`}>
        <div className="top-chrome">
          <header className="toolbar" data-tauri-drag-region>
            <button
              className="mac-btn"
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              title="Toggle Sidebar (Cmd+B)"
            >
              Sidebar
            </button>
            <button
              className="mac-btn"
              type="button"
              onClick={() => void pickFile()}
              title="Open File (Cmd+O)"
            >
              Open
            </button>
            <span className="toolbar-title">
              {activeDoc?.metadata.fileName ?? "Folio"}
              {effectiveActiveTab.isDirty && (
                <span className="dirty-dot" title="Unsaved changes" />
              )}
            </span>
            {activeDoc &&
              (activeDoc.initial.kind === "markdown" || activeDoc.initial.kind === "docx") &&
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
            <span className="toolbar-spacer" />
            {showSearch && (
              <div className="search-cluster" role="search">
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
                      className="mac-btn pill-tool"
                      type="button"
                      disabled={effectiveActiveTab.matchState.totalMatches === 0}
                      onClick={handlePrevMatch}
                      title="Previous match (Shift+Enter)"
                    >
                      Prev
                    </button>
                    <button
                      className="mac-btn pill-tool"
                      type="button"
                      disabled={effectiveActiveTab.matchState.totalMatches === 0}
                      onClick={handleNextMatch}
                      title="Next match (Enter)"
                    >
                      Next
                    </button>
                  </>
                )}
                <button type="button" className="mac-btn icon-btn" onClick={dismissFind} aria-label="Close Find">
                  <CloseIcon size={12} />
                </button>
              </div>
            )}
            {activeDoc && effectiveActiveTab.editMode && (
              <>
                <button
                  className="mac-btn"
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave(true)}
                  title="Save As (Cmd+Shift+S)"
                >
                  Save As
                </button>
                <button
                  className={`mac-btn primary ${effectiveActiveTab.isDirty ? "has-dirty" : ""}`}
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave(false)}
                  title="Save (Cmd+S)"
                >
                  {saving ? "Saving..." : "Save"}
                </button>
              </>
            )}
            {activeDoc && (
              <button
                className={`mac-btn ${effectiveActiveTab.editMode ? "active" : ""}`}
                type="button"
                onClick={toggleEdit}
                title="Toggle Edit Mode (Cmd+E)"
              >
                {effectiveActiveTab.editMode ? "Read" : "Edit"}
              </button>
            )}
            <button
              className="mac-btn theme-mode-btn"
              type="button"
              onClick={cycleTheme}
              title={`Theme: ${themeModeLabel(themeSettings.themeMode)} (Cmd+Shift+D to cycle)`}
            >
              <ThemeModeIcon mode={themeSettings.themeMode} />
              <span>{themeModeLabel(themeSettings.themeMode)}</span>
            </button>
            <button
              className={`mac-btn ${shortcutsOpen ? "active" : ""}`}
              type="button"
              onClick={() => setShortcutsOpen((v) => !v)}
              title="Keyboard Shortcuts (Cmd+/ or ?)"
            >
              Keys
            </button>
            <button
              className={`mac-btn ${aiOpen ? "active" : ""}`}
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                setAiOpen((v) => !v);
              }}
              title="BYOK Assistant (Cmd+J)"
            >
              AI
            </button>
            <button
              className={`mac-btn ${settingsOpen ? "active" : ""}`}
              type="button"
              onClick={() => {
                setAiOpen(false);
                setSettingsOpen((v) => !v);
              }}
              title="Customize (Cmd+,)"
            >
              Theme
            </button>
          </header>

          <nav className="tab-strip" aria-label="Open documents">
            <div className="tab-strip-scroll" role="tablist">
              {tabs.map((tab, idx) => {
                const isActive = tab.id === currentTabId;
                const badge = tabBadgeKind(tab);
                const title = tabDisplayTitle(tab);
                return (
                  <div
                    key={tab.id}
                    role="tab"
                    aria-selected={isActive}
                    tabIndex={isActive ? 0 : -1}
                    className={`doc-tab ${isActive ? "is-active" : ""}`}
                    onClick={() => setActiveTabId(tab.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setActiveTabId(tab.id);
                      }
                    }}
                    title={`${tab.path ?? "Welcome"} (Cmd+${idx < 9 ? idx + 1 : ""})`}
                  >
                    {badge === "HOME" ? (
                      <span className="tab-home-icon">
                        <HomeTabIcon size={12} />
                      </span>
                    ) : (
                      <KindBadge kind={badge} compact />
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
                      onClick={(e) => {
                        e.stopPropagation();
                        requestCloseTab(tab.id);
                      }}
                    >
                      <CloseIcon size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              className="tab-add-btn"
              onClick={openWelcomeTab}
              title="New Welcome Tab (Cmd+T)"
              aria-label="New tab"
            >
              <PlusIcon size={13} />
            </button>
          </nav>
        </div>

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
              <CloseIcon size={12} />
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

        <div className="tab-panels">
          {tabs.map((tab) => {
            const isActive = tab.id === currentTabId;
            const doc = tab.doc;
            const isLockedPane =
              doc?.initial.kind === "tabular" ||
              doc?.initial.kind === "pdf" ||
              doc?.initial.kind === "pptx" ||
              doc?.initial.kind === "image" ||
              (doc?.initial.kind === "markdown" && tab.editMode);

            return (
              <div
                key={tab.id}
                ref={(el) => {
                  scrollRefs.current[tab.id] = el;
                }}
                className={`content-scroll tab-panel ${isLockedPane ? "is-locked-pane" : ""} ${isActive ? "is-active" : "is-hidden"}`}
                aria-hidden={!isActive}
                inert={saving}
                onScroll={(e) => {
                  const nextScrolled = e.currentTarget.scrollTop > 4;
                  if (tab.scrolled !== nextScrolled) {
                    updateTab(tab.id, (t) => ({ ...t, scrolled: nextScrolled }));
                  }
                }}
              >
                {tab.loading && (
                  <section className="state-stage" role="status" aria-live="polite">
                    <div className="doc-loading-card">
                      <div className="loading-header">
                        <div className="spinner-ring" aria-hidden="true" />
                        <div className="loading-copy">
                          <strong>
                            Opening {tab.loadingPath ? splitDisplayPath(tab.loadingPath).name : "file"}
                          </strong>
                          <p>
                            {tab.loadingPath
                              ? splitDisplayPath(tab.loadingPath).dir
                              : "Preparing document view..."}
                          </p>
                        </div>
                      </div>
                      <div className="skeleton-lines" aria-hidden="true">
                        <span className="skeleton-line w-60" />
                        <span className="skeleton-line w-100" />
                        <span className="skeleton-line w-92" />
                        <span className="skeleton-line w-78" />
                        <span className="skeleton-line w-85" />
                      </div>
                    </div>
                  </section>
                )}

                {!tab.loading && tab.error && (
                  <section className="state-stage" role="alert">
                    <div className="error-state-card">
                      <div className="error-state-icon" aria-hidden="true">
                        <AlertIcon size={22} />
                      </div>
                      <h2>{tab.error.title}</h2>
                      <p>{tab.error.description}</p>
                      {tab.errorPath && (
                        <div className="error-path-pill" title={tab.errorPath}>
                          <KindBadge kind={fileBadgeFromPath(tab.errorPath)} compact />
                          <span>{splitDisplayPath(tab.errorPath).name}</span>
                        </div>
                      )}
                      {tab.error.detail && (
                        <pre className="error-detail-box">{tab.error.detail}</pre>
                      )}
                      <div className="error-state-actions">
                        {tab.errorPath && (
                          <button
                            className="mac-btn primary"
                            type="button"
                            onClick={() =>
                              void loadPath(tab.errorPath!, {
                                forceReload: true,
                                targetTabId: tab.id,
                              })
                            }
                          >
                            Retry
                          </button>
                        )}
                        <button
                          className="mac-btn"
                          type="button"
                          onClick={() => void pickFile(undefined, tab.id)}
                        >
                          Open Another File
                        </button>
                      </div>
                    </div>
                  </section>
                )}

                {!tab.loading && !tab.error && !doc && (
                  <section className="welcome-state">
                    <div className="welcome-inner">
                      <header className="welcome-header">
                        <div className="welcome-brand">
                          <FolioMark size={40} />
                          <h1>Folio</h1>
                        </div>
                        <p>Fast, native viewer and editor for every office and Markdown file</p>
                      </header>

                      <div className={`welcome-dropzone ${isDragging ? "drag-active" : ""}`}>
                        <p className="welcome-drop-label">
                          {isDragging
                            ? "Release to open in a new tab"
                            : "Drop any file here to open it in a new tab"}
                        </p>
                        <div className="welcome-actions">
                          <button
                            className="mac-btn primary welcome-open-btn"
                            type="button"
                            onClick={() => void pickFile()}
                          >
                            Open File (Cmd+O)
                          </button>
                          <button
                            className="mac-btn"
                            type="button"
                            onClick={() => void browseSamples()}
                          >
                            Browse Samples
                          </button>
                        </div>
                      </div>

                      {recentFiles.length > 0 && (
                        <div className="welcome-section">
                          <div className="welcome-section-head">
                            <span className="welcome-section-label">Recent Files</span>
                            <button
                              className="welcome-clear-btn"
                              type="button"
                              onClick={clearRecentFiles}
                            >
                              Clear Recents
                            </button>
                          </div>
                          <ul className="recent-list">
                            {recentFiles.map((filePath) => {
                              const { name, dir } = splitDisplayPath(filePath);
                              return (
                                <li key={filePath}>
                                  <button
                                    className="recent-item"
                                    type="button"
                                    onClick={() => void loadPath(filePath)}
                                    title={filePath}
                                  >
                                    <span className="recent-item-left">
                                      <KindBadge kind={fileBadgeFromPath(filePath)} compact />
                                      <span className="recent-name">{name}</span>
                                    </span>
                                    {dir && <span className="recent-dir">{dir}</span>}
                                  </button>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}

                      {sampleFiles.length > 0 && (
                        <div className="welcome-section">
                          <div className="welcome-section-head">
                            <span className="welcome-section-label">Sample Files</span>
                            {sampleFiles.length > 8 && (
                              <button
                                className="welcome-clear-btn"
                                type="button"
                                onClick={() => setShowAllSamples((v) => !v)}
                              >
                                {showAllSamples ? "Show Fewer" : `Show All (${sampleFiles.length})`}
                              </button>
                            )}
                          </div>
                          <div className="sample-grid">
                            {featuredSamples.map((sample) => (
                              <button
                                key={sample.path}
                                className="sample-card"
                                type="button"
                                onClick={() => void loadPath(sample.path)}
                                title={sample.name}
                              >
                                <div className="sample-card-top">
                                  <KindBadge kind={fileBadgeFromDocKind(sample.kind, sample.name)} />
                                  <span className="sample-size">{formatBytes(sample.sizeBytes)}</span>
                                </div>
                                <span className="sample-name">{sample.name}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="welcome-section">
                        <span className="welcome-section-label">Supported Formats</span>
                        <div className="format-pills">
                          {FORMAT_GROUPS.map((group) => (
                            <div key={group.label} className="format-pill">
                              <div className="format-pill-head">
                                <KindBadge kind={group.badge} compact />
                                <span className="format-label">{group.label}</span>
                              </div>
                              <span className="format-exts">{group.exts}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {!tab.loading && !tab.error && doc?.initial.kind === "markdown" && tab.editMode && (
                  <MarkdownEditor
                    ref={(instance) => {
                      editorRefs.current[tab.id] = instance;
                    }}
                    docId={doc.metadata.docId}
                    initialMarkdown={doc.initial.rawMarkdown}
                    initialHtml={doc.initial.html}
                    onDirtyChange={getDirtyHandler(tab.id)}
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
                )}
                {!tab.loading && !tab.error && doc?.initial.kind === "markdown" && !tab.editMode && (
                  doc.initial.rawMarkdown.length === 0 ? (
                    <section className="state-stage">
                      <div className="empty-document">
                        <h2>This Markdown file is empty</h2>
                        <button type="button" className="mac-btn primary" onClick={toggleEdit}>
                          Start writing
                        </button>
                      </div>
                    </section>
                  ) : <RichHtmlViewer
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

                {!tab.loading && !tab.error && doc?.initial.kind === "docx" && tab.editMode && (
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
                      onExit={toggleEdit}
                    />
                  </Suspense>
                )}
                {!tab.loading && !tab.error && doc?.initial.kind === "docx" && !tab.editMode && (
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

                {!tab.loading && !tab.error && doc?.initial.kind === "tabular" && (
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

                {!tab.loading && !tab.error && doc?.initial.kind === "pdf" && (
                  <PdfViewer
                    ref={(instance) => {
                      pdfRefs.current[tab.id] = instance;
                    }}
                    docId={doc.metadata.docId}
                    streamUrl={doc.initial.streamUrl}
                    editMode={tab.editMode}
                    isActive={isActive}
                    searchQuery={tab.searchQuery}
                    onDirtyChange={getDirtyHandler(tab.id)}
                    onMatchStateChange={getMatchHandler(tab.id)}
                  />
                )}

                {!tab.loading && !tab.error && doc?.initial.kind === "pptx" && (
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
                  />
                )}

                {!tab.loading && !tab.error && doc?.initial.kind === "image" && (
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
                    onDirtyChange={getDirtyHandler(tab.id)}
                  />
                )}
              </div>
            );
          })}
        </div>

        <SettingsDrawer
          open={settingsOpen}
          settings={themeSettings}
          onChange={setThemeSettings}
          onClose={() => setSettingsOpen(false)}
          onCopyStyledHtml={handleCopyStyledHtml}
          canExportHtml={canExportHtml}
        />

        <AiDrawer
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          getContextText={getContextText}
        />
      </section>

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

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

      {isDragging && activeDoc && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay-badge">Drop to open in a new tab</div>
        </div>
      )}
    </div>
  );
}
