# Folio Real-App Bug Bash Report

Tested against installed `/Applications/Folio.app` (commit `bc88ce3`, Developer ID signed, App Sandbox enabled) using real sample files in `~/Documents/folio-samples/` and editable copies in `~/Documents/folio-test-copies/`.

## P0 (Critical / Unusable)

### P0-1: Opening PDF, XLSX, CSV, or Image while another tab is open silently drops the document
- **Repro:** Launch `/Applications/Folio.app`, open `folio-markdown-showcase.md`, then run `open -a /Applications/Folio.app ~/Documents/folio-samples/arxiv-1706.03762.pdf` (or any XLSX, CSV, or PNG).
- **Observed:** A tab is created, but `activeDoc` remains `null`, window title reverts to `Folio`, and the canvas shows the Welcome/Workspace state instead of the document.
- **Root Cause:** In `src/App.tsx` (`loadPath`), `setTabs((prev) => [...prev, newTab])` is called before `await openDocument(path)`. Because PDF/XLSX/CSV/Image open in <5ms, `openDocument` resolves *before* React commits and updates `tabsRef.current`. The guard `tabsRef.current.some((t) => t.id === targetId)` returns `false`, causing `loadPath` to immediately call `closeDocument` and abort.
- **Fix:** Track live tab IDs synchronously in a `Set<string>` ref (updated immediately on add/remove, not only inside `useEffect`), and ensure `setActiveTabId(targetId)` always focuses the opened tab.

### P0-2: PDF rendering crashes in WKWebView (`undefined is not a function (near '...r of n...')`)
- **Repro:** Open `arxiv-1706.03762.pdf` (or any PDF in `~/Documents/folio-samples/`) in `/Applications/Folio.app`.
- **Observed:** Page toolbar shows `1 / 15`, but the PDF canvas shows an error banner: `undefined is not a function (near '...r of n...')` and no page renders.
- **Root Cause:** `pdfjs-dist` v5.7.284 `TextLayer` / rendering path in `src/viewers/PdfViewer.tsx` fails in macOS WKWebView (passing `textContent` vs `ReadableStream` or unsupported iterator in WKWebView's JS engine).
- **Fix:** Fix PDF canvas + selectable text layer rendering in `PdfViewer.tsx` so every PDF in `folio-samples` (`arxiv-1706.03762.pdf`, `pdfjs-tracemonkey.pdf`, `pdfjs-annotations.pdf`, `pdfjs-rotation.pdf`, `pdfjs-canvas.pdf`, `pdfjs-basicapi.pdf`) renders cleanly at HiDPI with selectable text, working search, page navigation, zoom, and PDF edit/save. If `TextLayer` throws on an edge case, isolate it so the rendered PDF canvas is never replaced by an error banner.

### P0-3: Native macOS Menu Bar incomplete and `Cmd+W` closes the entire window instead of the active tab
- **Repro:** Open 2+ tabs in `/Applications/Folio.app` and press `Cmd+W`, or inspect the macOS menu bar.
- **Observed:** `File > Close Window` intercepts `Cmd+W` at the AppKit level and closes the entire window. There is no `View` menu, no `Help` menu, and `File` / `Edit` / `Window` are missing standard items (New Tab, Close Tab, Save, Save As, Find, Find Next/Prev, Edit Mode, Toggle Sidebar, Zoom In/Out/Actual Size, Theme, Shortcuts, Next/Previous Tab).
- **Fix:** Build a complete macOS HIG menu bar in `src-tauri/src/lib.rs` with proper accelerators and event wiring to the frontend (`Cmd+W` = Close Tab when multiple tabs or open doc, close window only when on single empty Welcome tab; `Cmd+Shift+W` = Close Window).

## P1 (Broken or Degraded Features)

### P1-1: Corrupt PDF error misclassified as "Unsupported file format"
- **Repro:** Open `~/Documents/folio-samples/edge-cases/corrupt.pdf`.
- **Observed:** Error state title says "Unsupported file format" even though `.pdf` is supported and the detail says `Parse failed: File has .pdf extension but invalid or corrupt PDF header.`.
- **Fix:** Classify parse/corrupt/header errors cleanly as "Unable to read this file" with a clear recovery action (Open Another File / Retry / Close Tab).

### P1-2: Unpolished, empty-feeling UI chrome, cluttered toolbar, and disjointed sidebar
- **Repro:** Launch `/Applications/Folio.app` on Welcome screen and across all formats.
- **Observed:** Toolbar mixes 8+ raw text buttons (`Sidebar`, `Open`, `Edit`, `System`, `Keys`, `AI`, `Theme`, `New tab`) without macOS HIG unified toolbar grouping, clear hierarchy, or native icon+tooltip clarity. Sidebar shows "Workspace / N open tabs" duplicating the tab bar instead of a clean macOS source-list sidebar. Welcome screen, loading states, and empty states feel sparse and unfinished.
- **Fix:** Execute the full macOS HIG + Design Engineering redesign specified in `docs/DESIGN.md`.

### P1-3: Edit + Save end-to-end reliability across all formats under App Sandbox
- **Repro:** Open editable copies of MD, DOCX, XLSX, CSV, PPTX, PDF, and PNG in `/Applications/Folio.app`, press `Cmd+E`, make an edit, press `Cmd+S`, close and reopen.
- **Fix:** Verify and fix any friction in every format's edit/save flow, dirty indicator, Save / Save As toolbar affordance, unsaved-changes confirmation modal, and backup creation.

### P1-4: Find (`Cmd+F`) visibility, focus, and cross-format behavior
- **Repro:** Press `Cmd+F` in MD, DOCX, PDF, XLSX/CSV, and PPTX.
- **Fix:** Ensure `Cmd+F` (both via keyboard and `Edit > Find...`) always opens and focuses a crisp floating find bar with match count, Prev/Next buttons, `Enter`/`Shift+Enter` navigation, and `Escape` dismiss.

## P2 (Polish & Release Readiness)

### P2-1: Version mismatch across manifests
- **Observed:** `package.json`, `src-tauri/tauri.conf.json`, and `Info.plist` still say `0.1.0` while `CHANGELOG.md` is at `0.2.0`.
- **Fix:** Bump version consistently to `0.2.1` across `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `CHANGELOG.md`.

### P2-2: AI button noise when no API key is configured
- **Observed:** Prominent `AI` text button sits in the primary toolbar even when no BYOK key is set.
- **Fix:** Move AI / BYOK setup cleanly into Settings or keep a subtle icon button only when relevant, never crowding primary document controls.

### P2-3: Accessibility, Dark Mode, and Motion polish
- **Observed:** Missing `aria-label` / VoiceOver labels on icon controls, inconsistent focus rings, transitions firing during theme switches, and non-concentric border radii in nested containers.
- **Fix:** Apply all accessibility, true dark mode, concentric radius, optical alignment, and `prefers-reduced-motion` rules from `docs/DESIGN.md`.

