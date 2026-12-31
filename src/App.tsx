import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { AiDrawer } from "./components/AiDrawer";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { SplitSidebar } from "./components/SplitSidebar";
import { copyStyledHtml } from "./lib/exportHtml";
import { closeDocument, drainPendingOpens, openDocument, usesNativeVibrancy } from "./lib/ipc";
import {
  applyThemeSettings,
  loadThemeSettings,
  saveThemeSettings,
  type UserThemeSettings,
} from "./themes/presets";
import type { OpenDocumentResponse } from "./types/document";
import { PdfViewer } from "./viewers/PdfViewer";
import { RichHtmlViewer } from "./viewers/RichHtmlViewer";
import { TabularViewer } from "./viewers/TabularViewer";

// Lazy-loaded so Tiptap adds zero bytes to initial cold-start JS execution.
const TiptapEditor = lazy(() => import("./viewers/TiptapEditor"));

export default function App() {
  const [doc, setDoc] = useState<OpenDocumentResponse | null>(null);
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [scrolled, setScrolled] = useState(false);
  const [themeSettings, setThemeSettings] = useState<UserThemeSettings>(() => loadThemeSettings());

  const searchInputRef = useRef<HTMLInputElement>(null);
  const proseRef = useRef<HTMLElement>(null);
  const activeDocId = useRef<string | null>(null);
  const lastOpenedPath = useRef<{ path: string; ts: number } | null>(null);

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
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(id);
  }, [toast]);

  const loadPath = useCallback(async (path: string) => {
    const now = Date.now();
    if (
      lastOpenedPath.current &&
      lastOpenedPath.current.path === path &&
      now - lastOpenedPath.current.ts < 500
    ) {
      return;
    }
    lastOpenedPath.current = { path, ts: now };

    setError(null);
    setSearchQuery("");
    setActiveSheetIndex(0);
    setEditMode(false);
    setScrolled(false);
    try {
      const next = await openDocument(path);
      if (activeDocId.current) {
        void closeDocument(activeDocId.current);
      }
      activeDocId.current = next.metadata.docId;
      setDoc(next);
      await getCurrentWindow().setTitle(`${next.metadata.fileName} - Folio`);
    } catch (err) {
      const msg =
        typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : String(err);
      setError(msg);
    }
  }, []);

  const pickFile = useCallback(async () => {
    const selected = await open({
      multiple: false,
      filters: [
        {
          name: "Documents",
          extensions: ["md", "mdx", "markdown", "csv", "tsv", "xls", "xlsx", "xlsm", "ods", "docx", "pdf"],
        },
      ],
    });
    if (typeof selected === "string") {
      await loadPath(selected);
    }
  }, [loadPath]);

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

  useEffect(() => {
    void drainPendingOpens()
      .then((paths) => {
        if (paths.length > 0) void loadPath(paths[paths.length - 1]);
      })
      .catch(() => {
        // Plain browser preview.
      });
    const unlisten = listen<string[]>("documents-opened", (ev) => {
      if (ev.payload.length > 0) {
        void loadPath(ev.payload[ev.payload.length - 1]);
      }
    }).catch(() => () => {});
    return () => {
      void unlisten.then((fn) => fn());
      if (activeDocId.current) void closeDocument(activeDocId.current);
    };
  }, [loadPath]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === "o") {
        e.preventDefault();
        void pickFile();
      } else if (mod && key === "f") {
        e.preventDefault();
        setShowSearch(true);
        requestAnimationFrame(() => searchInputRef.current?.focus());
      } else if (mod && key === "b") {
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
      } else if (mod && key === "e" && doc?.initial.kind === "markdown") {
        e.preventDefault();
        setEditMode((v) => !v);
      } else if (e.key === "Escape") {
        setShowSearch(false);
        setSearchQuery("");
        setSettingsOpen(false);
        setAiOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pickFile, doc]);

  const headings = doc?.metadata.headings ?? [];
  const sheets = doc?.metadata.sheets ?? [];
  const canEditMarkdown = doc?.initial.kind === "markdown";
  const canExportHtml = doc?.initial.kind === "markdown" || doc?.initial.kind === "docx";

  return (
    <div className={`window-frame ${sidebarOpen ? "" : "sidebar-collapsed"}`}>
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
              {doc ? doc.metadata.fileName : "Open a Markdown, CSV, Excel, ODS, Word, or PDF file."}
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
          <span className="toolbar-title">{doc?.metadata.fileName ?? "Folio"}</span>
          <span className="toolbar-spacer" />
          {showSearch && (
            <input
              ref={searchInputRef}
              className="mac-search"
              placeholder="Filter or find..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          )}
          {canEditMarkdown && (
            <button
              className={`mac-btn ${editMode ? "active" : ""}`}
              type="button"
              onClick={() => setEditMode((v) => !v)}
              title="Toggle Draft Editor (Cmd+E)"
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
        {toast && <div className="toast-banner">{toast}</div>}

        <div
          className={`content-scroll ${
            doc?.initial.kind === "tabular" || doc?.initial.kind === "pdf" ? "is-locked-pane" : ""
          }`}
          onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)}
        >
          {!doc && (
            <section className="empty-state">
              <h1>Folio</h1>
              <p>Instant read-only viewer for Markdown, spreadsheets, Word, and PDF files.</p>
              <button className="mac-btn primary" type="button" onClick={() => void pickFile()}>
                Open File (Cmd+O)
              </button>
            </section>
          )}

          {doc?.initial.kind === "markdown" && editMode && (
            <Suspense fallback={<div className="pdf-loading">Loading editor...</div>}>
              <TiptapEditor initialHtml={doc.initial.html} onExit={() => setEditMode(false)} />
            </Suspense>
          )}
          {doc?.initial.kind === "markdown" && !editMode && (
            <RichHtmlViewer
              html={doc.initial.html}
              searchQuery={searchQuery}
              articleRefOut={proseRef}
            />
          )}
          {doc?.initial.kind === "docx" && (
            <RichHtmlViewer
              html={doc.initial.html}
              searchQuery={searchQuery}
              articleRefOut={proseRef}
            />
          )}
          {doc?.initial.kind === "tabular" && (
            <TabularViewer
              docId={doc.metadata.docId}
              sheets={doc.initial.sheets}
              activeSheetIndex={activeSheetIndex}
              onSelectSheet={setActiveSheetIndex}
              searchQuery={searchQuery}
              onScrollTopChange={(top) => setScrolled(top > 4)}
            />
          )}
          {doc?.initial.kind === "pdf" && <PdfViewer streamUrl={doc.initial.streamUrl} />}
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
    </div>
  );
}
