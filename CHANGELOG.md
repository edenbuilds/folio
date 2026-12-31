# Changelog

All notable changes to Folio will be documented in this file.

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
