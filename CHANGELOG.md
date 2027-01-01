# Changelog

All notable changes to Folio will be documented in this file.

## [0.3.3] - 2027-01-02

### Added
- **Bundled `folio-mcp` sidecar:** Packaged as a universal (`arm64` + `x86_64`) Tauri `externalBin` inside `Folio.app/Contents/MacOS/folio-mcp`, signed with Developer ID, Hardened Runtime, and timestamp (no App Sandbox on the direct helper). Added `scripts/build-mcp-sidecar.sh`, App Translocation detection, and startup detection for stale client config entries.
- **Signed auto-updates (OSS only):** Configured `tauri-plugin-updater` in `src-tauri/tauri.oss.conf.json` with minisign public key verification and GitHub Releases `latest.json` endpoint. Added Rust `check_for_updates` / `install_update` commands, **Check for Updates...** in the macOS app menu, Settings, More menu, and `Cmd+K`, daily automatic check toggle (default on), calm offline/error notices, and unsaved-tab warnings. Added `scripts/build-updater-manifest.sh`. Mac App Store builds exclude the updater completely.
- **Bundled sample files:** Added three small self-contained original files in `src-tauri/resources/samples/` (`Welcome to Folio.md`, `Folio sample.csv`, and two-page `Folio sample.pdf`, under 10 KB total) sharing the searchable phrase `"Harbor Lantern"`. Accessible from Home on a clean install (labeled "Sample") and from `Cmd+K` ("Open Sample"), copied no-clobber into user app data so edits never modify the signed app bundle.
- **CI and local verification:** Expanded `.github/workflows/ci.yml` and `release.yml` to run `node --test tests/*.test.mjs`, `cargo test --workspace --locked`, `folio-mcp` smoke tests, explicit notarization `Accepted` status checks, ULFO universal DMG packaging with `/Applications` symlink, and updater artifact publishing. Added `scripts/verify-release-local.sh` for full local release verification (including DMG size < 10 MB, universal `lipo`, `codesign`, `spctl`, and secret scan).
- **Security contact and docs:** Updated `README.md`, `CHANGELOG.md`, `SECURITY.md`, `PRIVACY.md`, `CONTRIBUTING.md`, and `AboutModal.tsx` with `omkar@affiniti.tech` and GitHub private vulnerability reporting.

### Changed
- **Calm UI declutter (>50% reduction in always-visible controls):** Consolidated chrome into one top bar, switched the left sidebar to document-only navigation (hidden on Home), simplified Home to one drop area and one Recents list, neutralized format badges (reserving lime for citations and the logo), adopted macOS system typography with Geist headings, switched spreadsheets to `A, B, C...` headers with sheets solely in the sidebar, tucked E-Sign/redaction/conversions/ZIP export behind `Cmd+K` and More menus, and gated Canvas, Plugins, Groups & Tags, Custom CSS, and In-app Chat behind a single **Experimental features** toggle (default OFF). See [docs/declutter-audit.md](docs/declutter-audit.md).
- **Direct OSS sandbox removal:** Removed `com.apple.security.app-sandbox` from `src-tauri/Entitlements.direct.plist` (Hardened Runtime retained) so **Connect to AI** writes directly to real AI client config files with timestamped backups and preserved permissions. Added one-time non-destructive migration from older sandbox containers (`src-tauri/src/migration.rs`). Mac App Store builds stay sandboxed.

### Security (Breaking)
- **Deny-by-default MCP scope:** `folio-mcp` and its `--json` CLI now deny all document reads, searches, listings, resources, prompts, and exports when `FOLIO_MCP_SCOPE_PATHS` is unset, empty, or contains only invalid entries. Existing unscoped AI client configs must be reconnected via **Connect to AI**.
- **Scoped, no-clobber ZIP export:** `export_zip` requires an explicit `FOLIO_MCP_EXPORT_DIR`, validates canonicalized parent directories against traversal and symlink escapes, fails if any input disappears, and writes atomically with no-clobber guarantees. Applied no-clobber protection to UI ZIP exports as well.

## [0.3.2] - 2027-01-01

### Fixed
- **Scoped `Cmd+A` select-all:** Stopped closed modal backdrops and stale selectors from swallowing `Cmd+A` inside active documents and inputs.
- **Icon standardization:** Migrated all UI icons to per-icon `lucide-react` imports standardized at 16px / 18px with consistent stroke weight and zero inline UI SVGs.
- **Responsive preview:** Hardened viewport preset sizing, orientation rotation, and `Cmd+Alt+1..5` / `Cmd+Alt+R` shortcuts.

## [0.3.1] - 2027-01-01

### Changed
- **Release size optimization:** Tuned LTO, stripping, font loading, lazy-loaded frontend chunks, and ULFO DMG compression.
- **Editor and inspector upgrade:** Upgraded the MIT Tiptap editor, added the collapsible Right Inspector sidebar, and refined 8px-grid spacing.

## [0.3.0] - 2027-01-01

### Added
- **Connect to AI:** Added local stdio MCP configuration preview, timestamped backups, safe merge, and disconnect for 9 AI clients, plus the `folio` CLI wrapper, Claude/Codex Skills pack, and declarative plugin manifests.
- **Expanded workspace tools:** Added JSON viewer/schema tools, PDF E-Sign with SHA-256 audit trail, ZIP archive browsing and batch export, About/Legal modal, `PRIVACY.md`, and complete third-party license notices.

## [0.2.1] - 2027-01-01

### Fixed
- **PDF dev-mode CORS & IPC fallback:** `handle_docstream_request` in `src-tauri/src/lib.rs` now sets `Access-Control-Allow-Origin` dynamically for `http://localhost:1420` and `http://127.0.0.1:1420` in debug builds alongside `tauri://localhost`, adds `Vary: Origin`, and responds to `OPTIONS` preflight requests with `Range, Content-Type` allowed headers and `Content-Range, Accept-Ranges, Content-Length` exposed headers. `PdfViewer` now falls back automatically to `readPdfBytes(docId)` over IPC if `docstream://` loading fails.
- **Floating Find bar visibility:** Raised `.search-cluster` stacking order (`z-index: 35`), sharpened its border and layered popover shadow, and removed the `opacity: 0` entry animation flash so match counts, Prev/Next buttons, and Close always render visibly at the top-right of the document pane.
- **XLSX sidebar dimensions:** Only display the `{rowCount}x{colCount}` badge when both counts are greater than zero so lazy/unmeasured workbook sheets no longer show misleading `0x0` badges.
- **Recent Files active highlight:** Tightened the active tab path comparison, added `aria-current="page"`, and snapped `.sidebar-item` selection color changes immediately so only the single active tab's file row highlights in lavender (no lingering multi-row transition ghosts).
- **PDF render completion signal:** Added `data-rendered-page` on `.pdf-page-container` after `page.render()` completes, and added a capture-only `rAF` pump plus animation flush in `src/lib/captureShots.ts` so WKWebView screenshots capture fully painted PDF pages and settled control states.

### Changed
- **macOS HIG redesign & visual polish:** Updated unified toolbar, source-list sidebar, tab strip, dark mode palette, and settings drawer styling across all document formats.
- **v0.2.1 screenshot release set:** Recaptured all 13 native macOS WKWebView screenshots in `docs/screenshots/raw/` (`2880x1800`), regenerated `docs/screenshots/1440x900/` and marketing frames (`docs/screenshots/marketing/`, `docs/screenshots/marketing-1440/`), and featured the real screenshots in `README.md`.

## [0.2.0] - 2026-12-31

### Added
- **Full Multi-Format Editing Suite (`Cmd+E`):**
  - **Markdown (`.md`, `.markdown`, `.mdx`):** Split Raw Markdown + live preview and Rich WYSIWYG (Tiptap) toggle, syntax highlighting via `highlight.js`, relative local images over `docstream://`, live reload on disk changes, and round-trip saving.
  - **Word Documents (`.docx`):** Upgraded OOXML fidelity (styles, colors, highlights, nested lists, merged tables, embedded images, headers & footers, page layout) plus Tiptap WYSIWYG editing and native Rust OOXML round-trip saving.
  - **Spreadsheets (`.xlsx`, `.xls`, `.xlsm`, `.ods`, `.csv`, `.tsv`):** Frozen header rows, inline cell editing, formula/value bar, add/delete rows, add sheets, and round-trip saving via `umya-spreadsheet` (MIT) and `csv`.
  - **Presentations (`.pptx`):** Native Rust OOXML slide parser with thumbnails sidebar, scaled slide canvas, speaker notes, and slide/text/notes editing with round-trip OOXML saving.
  - **PDF (`.pdf`):** Selectable text layer, cross-page `Cmd+F` search, zoom, page jump, collapsible thumbnails sidebar, plus lazy-loaded `pdf-lib` (MIT) editing (text annotations, highlights, AcroForm filling, page rotate/reorder/delete, PDF merge).
  - **Images (`.png`, `.jpg`, `.webp`, `.gif`, `.svg`, `.bmp`, `.tiff`, `.avif`, `.ico`):** Crisp viewer with zoom/fit/checkerboard toggle plus HTML5 Canvas editing (crop, rotate, flip, pen/rect/arrow/text annotations).
- **Safe Editing Guarantees:** `Cmd+S` Save, `Cmd+Shift+S` Save As, undo/redo, dirty-state dot, unsaved-changes guard, atomic writes, and automatic first-save backup under `.folio-backups/`.
- **Multi-Tab & Native Navigation:** Multi-tab bar (`Cmd+T`, `Cmd+W`, `Cmd+1..9`), Finder double-click opening in new tabs, System Light/Dark theme following (`Cmd+Shift+D`), `Cmd+F` find across formats, `Cmd+G` jump popover, `Cmd+/` keyboard shortcuts modal, and Quick Look-style `Space` stepping.
- **Permissive License Audit:** Added `docs/EDITING_STACK.md` and `THIRD_PARTY_LICENSES` documenting our MIT/Apache-2.0/BSD-only dependency stack.

## [0.1.0] - 2026-12-31

### Added
- **`folio-core`** pure-Rust document engine supporting Markdown, CSV/TSV, Excel/ODS, Word, and PDF byte-range streaming, with zip-slip and decompression guards.
- **`folio-mcp`** standalone stdio MCP server and `--json` CLI.
- **`src-tauri`** thin Tauri v2 macOS shell with `oss` and `mas` Cargo features.
- **React 19 + Vite frontend** with virtualized spreadsheet scrolling, self-hosted `pdfjs-dist`, 6 editorial themes, KaTeX/Mermaid, and optional BYOK AI drawer.
