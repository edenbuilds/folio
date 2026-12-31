import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { AiDrawer } from "./components/AiDrawer";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { SplitSidebar } from "./components/SplitSidebar";
import { copyStyledHtml } from "./lib/exportHtml";
import { formatBytes, formatError } from "./lib/format";
import {
  closeDocument,
  drainPendingOpens,
  getSamplesDir,
  listSampleFiles,
  openDocument,
  promptSaveAs,
  usesNativeVibrancy,
} from "./lib/ipc";
import {
  applyThemeSettings,
  loadThemeSettings,
  saveThemeSettings,
  type UserThemeSettings,
} from "./themes/presets";
import type {
  DocKind,
  EditorSaveHandle,
  FileChangedPayload,
  OpenDocumentResponse,
  SampleFileInfo,
  SaveResponse,
  SearchMatchState,
  SearchNavigationHandle,
} from "./types/document";
import { ImageViewer } from "./viewers/ImageViewer";
import { MarkdownEditor } from "./viewers/MarkdownEditor";
import { PdfViewer, type PdfViewerHandle } from "./viewers/PdfViewer";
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
  { label: "Markdown", exts: ".md, .mdx" },
  { label: "Word", exts: ".docx" },
  { label: "PDF", exts: ".pdf" },
  { label: "Spreadsheets", exts: ".csv, .tsv, .xlsx, .xls, .ods" },
  { label: "Presentations", exts: ".pptx" },
  { label: "Images", exts: ".png, .jpg, .webp, .gif, .svg" },
] as const;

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

export default function App() {
  const [doc, setDoc] = useState<OpenDocumentResponse | null>(null);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [diskChangedBanner, setDiskChangedBanner] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [matchState, setMatchState] = useState<SearchMatchState>({
    currentMatch: 0,
    totalMatches: 0,
  });
  const [scrolled, setScrolled] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [recentFiles, setRecentFiles] = useState<string[]>(() => loadRecentFiles());
  const [sampleFiles, setSampleFiles] = useState<SampleFileInfo[]>([]);
  const [themeSettings, setThemeSettings] = useState<UserThemeSettings>(() => loadThemeSettings());

  const searchInputRef = useRef<HTMLInputElement>(null);
  const proseRef = useRef<HTMLElement>(null);
  const richNavRef = useRef<SearchNavigationHandle>(null);
  const editorRef = useRef<EditorSaveHandle>(null);
  const pdfRef = useRef<PdfViewerHandle>(null);
  const activeDocId = useRef<string | null>(null);
  const activePathRef = useRef<string | null>(null);
  const isDirtyRef = useRef(false);
  const lastOpenedPath = useRef<{ path: string; ts: number } | null>(null);
  const pickingRef = useRef(false);
  const htmlDragDepth = useRef(0);

  useEffect(() => {
    activePathRef.current = activePath;
  }, [activePath]);

  useEffect(() => {
    isDirtyRef.current = isDirty;
  }, [isDirty]);

  useEffect(() => {
    applyThemeSettings(themeSettings);
    saveThemeSettings(themeSettings);
  }, [themeSettings]);

  useEffect(() => {
    void usesNativeVibrancy()
      .then((enabled) => {
        if (enabled) document.documentElement.classList.add("vibrant");
      })
      .catch(() => {
        // Plain Vite preview outside Tauri.
      });

    void listSampleFiles()
      .then((items) => setSampleFiles(items))
      .catch(() => {
        // Ignore when running outside Tauri.
      });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(id);
  }, [toast]);

  const loadPath = useCallback(async (path: string, forceReload = false) => {
    const now = Date.now();
    if (
      !forceReload &&
      lastOpenedPath.current &&
      lastOpenedPath.current.path === path &&
      now - lastOpenedPath.current.ts < 500
    ) {
      return;
    }
    lastOpenedPath.current = { path, ts: now };

    setError(null);
    setDiskChangedBanner(false);
    setSearchQuery("");
    setMatchState({ currentMatch: 0, totalMatches: 0 });
    setActiveSheetIndex(0);
    if (!forceReload) {
      setEditMode(false);
    }
    setIsDirty(false);
    setScrolled(false);
    try {
      const next = await openDocument(path);
      if (activeDocId.current) {
        void closeDocument(activeDocId.current).catch(() => {});
      }
      activeDocId.current = next.metadata.docId;
      setActivePath(path);
      setDoc(next);
      setRecentFiles((prev) => {
        const updated = [path, ...prev.filter((p) => p !== path)].slice(0, MAX_RECENT_FILES);
        saveRecentFiles(updated);
        return updated;
      });
      void getCurrentWindow()
        .setTitle(`${next.metadata.fileName} - Folio`)
        .catch(() => {});
    } catch (err) {
      setError(formatError(err));
    }
  }, []);

  const announceSave = useCallback((res: SaveResponse) => {
    if (res.backupPath) {
      setToast(`Saved, original backed up to ${shortBackupLabel(res.backupPath)}`);
    } else {
      const { name } = splitDisplayPath(res.savedPath);
      setToast(`Saved ${name} (${formatBytes(res.bytesWritten)})`);
    }
  }, []);

  const handleSave = useCallback(
    async (saveAs = false) => {
      if (!doc || saving) return;
      const activeHandle =
        doc.initial.kind === "pdf" ? pdfRef.current : editorRef.current;
      if (!activeHandle) return;

      let saveAsPath: string | undefined;
      if (saveAs) {
        const cfg = saveDialogConfig(doc.metadata.kind, activePathRef.current);
        const chosen = await promptSaveAs(cfg);
        if (!chosen) return;
        saveAsPath = chosen;
      }

      setSaving(true);
      setError(null);
      try {
        const res = await activeHandle.save(saveAsPath);
        if (res) {
          setIsDirty(false);
          announceSave(res);
          setDiskChangedBanner(false);
        }
      } catch (err) {
        setError(formatError(err));
      } finally {
        setSaving(false);
      }
    },
    [doc, saving, announceSave]
  );

  const pickFile = useCallback(
    async (defaultPath?: string) => {
      if (pickingRef.current) return;
      pickingRef.current = true;
      setError(null);
      const filters = [
        {
          name: "Documents",
          extensions: [...SUPPORTED_EXTENSIONS],
        },
      ];
      try {
        let selected: string | string[] | null;
        try {
          selected = await open({
            multiple: false,
            ...(defaultPath ? { defaultPath } : {}),
            filters,
          });
        } catch {
          if (!defaultPath) throw new Error("Unable to open file picker.");
          selected = await open({
            multiple: false,
            filters,
          });
        }
        if (typeof selected === "string") {
          await loadPath(selected);
        }
      } catch (err) {
        setError(formatError(err));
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

  const getContextText = useCallback(() => {
    const sel = window.getSelection()?.toString().trim();
    if (sel) return sel;
    if (proseRef.current) return proseRef.current.innerText;
    return doc ? `Document: ${doc.metadata.fileName} (${doc.metadata.kind})` : "";
  }, [doc]);

  const handleCopyStyledHtml = useCallback(() => {
    if (!proseRef.current) return;
    void copyStyledHtml(proseRef.current).then(
      () => setToast("Copied styled HTML to clipboard."),
      () => setError("Clipboard permission denied.")
    );
  }, []);

  const handleNextMatch = useCallback(() => {
    if (doc?.initial.kind === "pdf") pdfRef.current?.nextMatch();
    else richNavRef.current?.nextMatch();
  }, [doc]);

  const handlePrevMatch = useCallback(() => {
    if (doc?.initial.kind === "pdf") pdfRef.current?.prevMatch();
    else richNavRef.current?.prevMatch();
  }, [doc]);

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

    void drainPendingOpens()
      .then((paths) => {
        if (!cancelled && paths.length > 0) {
          void loadPath(paths[paths.length - 1]);
        }
      })
      .catch(() => {
        // Plain browser preview.
      });

    register(
      listen<string[]>("documents-opened", (ev) => {
        if (ev.payload.length > 0) {
          void loadPath(ev.payload[ev.payload.length - 1]);
          void drainPendingOpens().catch(() => {});
        }
      })
    );

    register(
      listen("menu-open-file", () => {
        void pickFile();
      })
    );

    register(
      listen<FileChangedPayload>("folio://file-changed", (ev) => {
        if (cancelled) return;
        const payload = ev.payload;
        if (!activeDocId.current) return;
        if (payload.doc_id !== activeDocId.current && payload.path !== activePathRef.current) {
          return;
        }
        if (isDirtyRef.current) {
          setDiskChangedBanner(true);
        } else if (activePathRef.current) {
          void loadPath(activePathRef.current, true);
          setToast("Reloaded updated file from disk.");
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
          const supported = [...dropped].reverse().find(isSupportedFile);
          if (supported) {
            void loadPath(supported);
          } else {
            const { name } = splitDisplayPath(dropped[dropped.length - 1]);
            setError(
              `Unsupported file type: ${name}. Supported formats: Markdown, Word (.docx), PDF, Spreadsheets, PPTX, and Images.`
            );
          }
        }
      })
    );

    return () => {
      cancelled = true;
      for (const fn of unlisteners) fn();
      if (activeDocId.current) {
        void closeDocument(activeDocId.current).catch(() => {});
      }
    };
  }, [loadPath, pickFile]);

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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      const insideProseMirror =
        e.target instanceof HTMLElement && Boolean(e.target.closest(".ProseMirror"));

      if (mod && key === "o") {
        e.preventDefault();
        void pickFile();
      } else if (mod && key === "f") {
        e.preventDefault();
        setShowSearch(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
      } else if (mod && key === "b" && !insideProseMirror) {
        e.preventDefault();
        setSidebarOpen((v) => !v);
      } else if (mod && e.key === ",") {
        e.preventDefault();
        setAiOpen(false);
        setSettingsOpen((v) => !v);
      } else if (mod && key === "j") {
        e.preventDefault();
        setSettingsOpen(false);
        setAiOpen((v) => !v);
      } else if (mod && key === "e" && doc) {
        e.preventDefault();
        setEditMode((v) => !v);
      } else if (mod && key === "s" && doc && editMode) {
        e.preventDefault();
        void handleSave(e.shiftKey);
      } else if (e.key === "Escape") {
        setShowSearch(false);
        setSearchQuery("");
        setMatchState({ currentMatch: 0, totalMatches: 0 });
        setSettingsOpen(false);
        setAiOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pickFile, doc, editMode, handleSave]);

  const headings = doc?.metadata.headings ?? [];
  const sheets = doc?.metadata.sheets ?? [];
  const canExportHtml = doc?.initial.kind === "markdown" || doc?.initial.kind === "docx";
  const isLockedPane =
    doc?.initial.kind === "tabular" ||
    doc?.initial.kind === "pdf" ||
    doc?.initial.kind === "pptx" ||
    doc?.initial.kind === "image" ||
    (doc?.initial.kind === "markdown" && editMode);
  const showMatchControls =
    showSearch &&
    searchQuery.trim().length > 0 &&
    (doc?.initial.kind === "markdown" ||
      doc?.initial.kind === "docx" ||
      doc?.initial.kind === "pdf");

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
                  document.getElementById(h.id)?.scrollIntoView({ behavior: "smooth" });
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
                className={`sidebar-item ${s.index === activeSheetIndex ? "active" : ""}`}
                onClick={() => setActiveSheetIndex(s.index)}
              >
                {s.name}
                {s.hidden ? " (hidden)" : ""}
              </button>
            ))}
          </>
        )}

        {headings.length === 0 && sheets.length === 0 && (
          <div className="sidebar-empty">
            <div className="sidebar-section-label">Document</div>
            <p className="sidebar-hint">
              {doc
                ? `${doc.metadata.fileName} (${formatBytes(doc.metadata.sizeBytes)})`
                : "Open a Markdown, Word, PDF, Spreadsheet, PPTX, or Image file."}
            </p>
          </div>
        )}
      </SplitSidebar>

      <section className={`content-column ${scrolled ? "scrolled" : ""}`}>
        <header className="toolbar" data-tauri-drag-region>
          <button
            className="mac-btn"
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            title="Toggle Sidebar (Cmd+B)"
          >
            Sidebar
          </button>
          <button className="mac-btn" type="button" onClick={() => void pickFile()}>
            Open
          </button>
          <span className="toolbar-title">
            {doc?.metadata.fileName ?? "Folio"}
            {isDirty && <span className="dirty-dot" title="Unsaved changes" />}
          </span>
          <span className="toolbar-spacer" />
          {showSearch && (
            <div className="search-cluster">
              <input
                ref={searchInputRef}
                className="mac-search"
                placeholder="Find or filter..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    if (e.shiftKey) handlePrevMatch();
                    else handleNextMatch();
                  }
                }}
              />
              {showMatchControls && (
                <>
                  <span className="match-pill">
                    {matchState.totalMatches > 0
                      ? `${matchState.currentMatch} / ${matchState.totalMatches}`
                      : "0"}
                  </span>
                  <button
                    className="mac-btn pill-tool"
                    type="button"
                    disabled={matchState.totalMatches === 0}
                    onClick={handlePrevMatch}
                    title="Previous match (Shift+Enter)"
                  >
                    Prev
                  </button>
                  <button
                    className="mac-btn pill-tool"
                    type="button"
                    disabled={matchState.totalMatches === 0}
                    onClick={handleNextMatch}
                    title="Next match (Enter)"
                  >
                    Next
                  </button>
                </>
              )}
            </div>
          )}
          {doc && editMode && (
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
                className={`mac-btn primary ${isDirty ? "has-dirty" : ""}`}
                type="button"
                disabled={saving}
                onClick={() => void handleSave(false)}
                title="Save (Cmd+S)"
              >
                {saving ? "Saving..." : "Save"}
              </button>
            </>
          )}
          {doc && (
            <button
              className={`mac-btn ${editMode ? "active" : ""}`}
              type="button"
              onClick={() => setEditMode((v) => !v)}
              title="Toggle Edit Mode (Cmd+E)"
            >
              {editMode ? "Read" : "Edit"}
            </button>
          )}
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

        {error && <div className="error-banner">{error}</div>}
        {diskChangedBanner && activePath && (
          <div className="disk-changed-banner">
            <span>File changed on disk.</span>
            <button
              className="mac-btn primary pill-tool"
              type="button"
              onClick={() => void loadPath(activePath, true)}
            >
              Reload
            </button>
            <button
              className="mac-btn pill-tool"
              type="button"
              onClick={() => setDiskChangedBanner(false)}
            >
              Dismiss
            </button>
          </div>
        )}
        {toast && <div className="toast-banner">{toast}</div>}

        <div
          className={`content-scroll ${isLockedPane ? "is-locked-pane" : ""}`}
          onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)}
        >
          {!doc && (
            <section className="welcome-state">
              <div className="welcome-inner">
                <header className="welcome-header">
                  <h1>Folio</h1>
                  <p>Fast local document viewer and editor.</p>
                </header>

                <div className={`welcome-dropzone ${isDragging ? "drag-active" : ""}`}>
                  <p className="welcome-drop-label">
                    {isDragging ? "Release to open in Folio" : "Drop a file anywhere in this window"}
                  </p>
                  <div className="welcome-actions">
                    <button className="mac-btn primary" type="button" onClick={() => void pickFile()}>
                      Open File
                      <kbd className="kbd-hint">Cmd+O</kbd>
                    </button>
                    <button className="mac-btn" type="button" onClick={() => void browseSamples()}>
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
                        Clear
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
                              <span className="recent-name">{name}</span>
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
                    <span className="welcome-section-label">Sample Files</span>
                    <ul className="recent-list">
                      {sampleFiles.slice(0, 8).map((sample) => (
                        <li key={sample.path}>
                          <button
                            className="recent-item"
                            type="button"
                            onClick={() => void loadPath(sample.path)}
                          >
                            <span className="recent-name">{sample.name}</span>
                            <span className="recent-dir">
                              {sample.kind.toUpperCase()} · {formatBytes(sample.sizeBytes)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="welcome-section">
                  <span className="welcome-section-label">Supported Formats</span>
                  <div className="format-pills">
                    {FORMAT_GROUPS.map((group) => (
                      <div key={group.label} className="format-pill">
                        <span className="format-label">{group.label}</span>
                        <span className="format-exts">{group.exts}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          )}

          {doc?.initial.kind === "markdown" && editMode && (
            <MarkdownEditor
              ref={editorRef}
              docId={doc.metadata.docId}
              initialMarkdown={doc.initial.rawMarkdown}
              initialHtml={doc.initial.html}
              onDirtyChange={setIsDirty}
              onSavedContent={(nextMarkdown, nextHtml) => {
                setDoc((prev) =>
                  prev && prev.initial.kind === "markdown"
                    ? {
                        ...prev,
                        initial: {
                          ...prev.initial,
                          rawMarkdown: nextMarkdown,
                          html: nextHtml,
                        },
                      }
                    : prev
                );
              }}
            />
          )}
          {doc?.initial.kind === "markdown" && !editMode && (
            <RichHtmlViewer
              ref={richNavRef}
              html={doc.initial.html}
              variant="markdown"
              searchQuery={searchQuery}
              articleRefOut={proseRef}
              onMatchStateChange={setMatchState}
            />
          )}

          {doc?.initial.kind === "docx" && editMode && (
            <Suspense fallback={<div className="pdf-loading">Loading editor...</div>}>
              <TiptapEditor
                ref={editorRef}
                docId={doc.metadata.docId}
                initialHtml={doc.initial.html}
                saveMode="docx"
                onDirtyChange={setIsDirty}
                onExit={() => setEditMode(false)}
              />
            </Suspense>
          )}
          {doc?.initial.kind === "docx" && !editMode && (
            <RichHtmlViewer
              ref={richNavRef}
              html={doc.initial.html}
              variant="docx"
              searchQuery={searchQuery}
              articleRefOut={proseRef}
              onMatchStateChange={setMatchState}
            />
          )}

          {doc?.initial.kind === "tabular" && (
            <TabularViewer
              ref={editorRef}
              docId={doc.metadata.docId}
              docKind={doc.metadata.kind}
              sheets={doc.initial.sheets}
              activeSheetIndex={activeSheetIndex}
              onSelectSheet={setActiveSheetIndex}
              searchQuery={searchQuery}
              editMode={editMode}
              onDirtyChange={setIsDirty}
              onScrollTopChange={(top) => setScrolled(top > 4)}
            />
          )}

          {doc?.initial.kind === "pdf" && (
            <PdfViewer
              ref={pdfRef}
              docId={doc.metadata.docId}
              streamUrl={doc.initial.streamUrl}
              editMode={editMode}
              searchQuery={searchQuery}
              onDirtyChange={setIsDirty}
              onMatchStateChange={setMatchState}
            />
          )}

          {doc?.initial.kind === "pptx" && (
            <PptxViewer
              ref={editorRef}
              docId={doc.metadata.docId}
              initialSlides={doc.initial.slides}
              aspectRatio={doc.initial.aspectRatio}
              editMode={editMode}
              onDirtyChange={setIsDirty}
            />
          )}

          {doc?.initial.kind === "image" && (
            <ImageViewer
              ref={editorRef}
              docId={doc.metadata.docId}
              streamUrl={doc.initial.streamUrl}
              mimeType={doc.initial.mimeType}
              width={doc.initial.width}
              height={doc.initial.height}
              formatLabel={doc.initial.formatLabel}
              sizeBytes={doc.metadata.sizeBytes}
              editMode={editMode}
              onDirtyChange={setIsDirty}
            />
          )}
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

      {isDragging && doc && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay-badge">Drop to open in Folio</div>
        </div>
      )}
    </div>
  );
}
