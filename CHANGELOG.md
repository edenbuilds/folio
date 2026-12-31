# Changelog

All notable changes to Folio will be documented in this file.

## [0.1.0] - 2026-12-31

### Added
- **`folio-core`** pure-Rust document engine supporting Markdown (`.md`, `.mdx`, `.markdown`), CSV/TSV (sparse byte-offset index), Excel/ODS (`.xls`, `.xlsx`, `.xlsm`, `.ods`), Word (`.docx`), and PDF byte-range streaming, with zip-slip and decompression guards.
- **`folio-mcp`** standalone stdio MCP server (`initialize`, `tools/list`, `tools/call`) and `--json` CLI exposing `folio_open_summary`, `folio_read_section`, `folio_query_sheet`, `folio_search_document`, and `folio_export_styled_html`.
- **`src-tauri`** thin Tauri v2 macOS shell with mutually exclusive `oss` (updater, optional vibrancy, BYOK AI via Keychain) and `mas` (offline, sandboxed, public Apple APIs only) Cargo features.
- **React 19 + Vite frontend** with virtualized spreadsheet scrolling, self-hosted `pdfjs-dist` over `docstream://`, 6 editorial themes, typography controls, scoped Custom CSS, Copy Styled HTML, lazy-loaded KaTeX/Mermaid, lazy-loaded Tiptap Markdown draft editor (`Cmd+E`), and optional BYOK AI drawer (`Cmd+J`).
- **One-click local installer** (`Install Folio.command`), release preflight scripts, benchmark harness, and distribution templates (Homebrew cask and macOS directory patches).
