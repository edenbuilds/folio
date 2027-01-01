<p>
  <img alt="Folio logo" src="assets/brand/folio-logo-master.svg" width="84" height="84" />
</p>

# Folio

[![Version: 0.3.0](https://img.shields.io/badge/version-0.3.0-3760F9.svg)](CHANGELOG.md)
[![License: MIT OR Apache-2.0](https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-17161B.svg)](LICENSE)
[![Platform: macOS 13+](https://img.shields.io/badge/platform-macOS%2013%2B-17161B.svg)](#install)
[![Rust](https://img.shields.io/badge/rust-edition%202024-3760F9.svg)](Cargo.toml)
[![Tauri v2](https://img.shields.io/badge/tauri-v2-17161B.svg)](src-tauri/Cargo.toml)

A fast, lightweight, strictly local-first macOS document viewer, editor, annotator, PDF E-Sign studio, and local MCP server for Markdown, Word, Excel/CSV, PowerPoint, PDFs, JSON, ZIP archives, and Images.

Open daily files on a Finder double-click without waiting on Microsoft Office, LibreOffice, or VS Code.

> **Status:** `v0.3.0`. Includes **Connect to AI** (local stdio MCP server for 9 AI clients, safe diff-preview config merge, `folio` CLI wrapper, Claude/Codex Skills pack, and declarative plugin manifests), Workspace Groups & Tags, ZIP ingest & batch export, PDF E-Sign with SHA-256 audit trail, Annotations, JSON schema validation & conversion, and full licensing documentation.

---

## Screenshots

Real macOS WKWebView captures are available under `docs/screenshots/marketing-1440/` and `docs/screenshots/round3/`.

![Folio welcome screen with supported formats and recent files](docs/screenshots/marketing-1440/01-welcome.png)

| Markdown & Diagrams | Word (`.docx`) |
|---|---|
| ![Markdown showcase with table, KaTeX, and Mermaid](docs/screenshots/marketing-1440/02-markdown.png) | ![DOCX viewer with heading outline](docs/screenshots/marketing-1440/03-docx.png) |

| PDF Streaming | Multi-Sheet Excel (`.xlsx`) |
|---|---|
| ![PDF viewer displaying Attention Is All You Need](docs/screenshots/marketing-1440/04-pdf.png) | ![XLSX workbook with clean sheet sidebar](docs/screenshots/marketing-1440/05-xlsx.png) |

| Floating Find Bar | Multi-Tab & Dark Mode |
|---|---|
| ![Floating Find bar with match count and highlights](docs/screenshots/marketing-1440/10-find.png) | ![Multi-tab PDF, DOCX, XLSX, PPTX, and Markdown](docs/screenshots/marketing-1440/12-multi-tab.png) |

---

## What's New in `v0.3.0`

- **Connect to AI Modal:** One-click detection, before/after diff preview, timestamped `.folio-backup`, safe merge, and disconnect for 9 clients: Claude Desktop, Claude Code, Cursor, Codex CLI, VS Code / Copilot, Windsurf, Zed, ChatGPT Desktop, and Generic MCP.
- **Expanded `folio-mcp` Server:** 9 MCP tools (`open_document`, `read_document`, `search_documents`, `inspect_pdf`, `list_zip`, `export_document`, `export_zip`, `list_annotations`, `list_group_files`), 7 preloaded prompts (`summarize-doc`, `extract-tables-json`, `compare-docs`, `fill-and-sign-pdf`, `redact-pii`, `convert-format`, `group-brief`), and scoped resources via `FOLIO_MCP_SCOPE_PATHS`.
- **`folio` CLI Wrapper:** Installs `~/.local/bin/folio` with `folio open`, `folio mcp`, `folio inspect`, `folio search`, `folio export`, `folio convert`, and `folio summary`.
- **Skills Pack & Plugins:** Install `skills/folio/SKILL.md` to `~/.claude/skills/folio/SKILL.md` or `~/.codex/skills/folio/SKILL.md`. Optional declarative manifests live in `~/.config/folio/plugins/*.json` ([docs/MCP_PLUGINS.md](docs/MCP_PLUGINS.md)).
- **About & Legal Modal:** Native macOS menu integration (**Folio > About Folio** and **Help > Acknowledgements**) with Overview, Acknowledgements, and Privacy tabs.
- **Complete Licensing & Privacy Docs:** Full dual `MIT OR Apache-2.0` text in [LICENSE](LICENSE), [NOTICE](NOTICE), programmatically generated [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) (synced with [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)), [PRIVACY.md](PRIVACY.md), and [docs/SHARING.md](docs/SHARING.md).

---

## Features by Format

- **Markdown (`.md`, `.mdx`, `.markdown`):** GFM tables, alerts, task lists, lazy-loaded KaTeX math, lazy-loaded Mermaid diagrams, 6 editorial themes, split/Tiptap editing, scoped Custom CSS, styled HTML export, and print-to-PDF.
- **Spreadsheets (`.csv`, `.tsv`, `.xls`, `.xlsx`, `.xlsm`, `.ods`):** Sparse byte-offset CSV indexing with virtualized scrolling (`@tanstack/react-virtual`), multi-sheet Excel/ODS parsing via `calamine`, and editing/saving.
- **Word Documents (`.docx`):** Pure-Rust `zip` + `quick-xml` reader/editor with headings, tables, inline styles, and zip-slip / decompression guards.
- **PDF (`.pdf`):** Byte-range streaming via `docstream://`, local `pdf-inspector` classification and Markdown extraction, PII redaction scan, annotations, and local E-Sign with SHA-256 audit trail.
- **PowerPoint (`.pptx`), JSON/GeoJSON, ZIP Archives, Images:** Slide viewer/editor, JSON tree/editor with schema validation & YAML/CSV/XLSX conversion, safe ZIP inspection & batch export, and image inspector/editor.
- **Workspace Shell:** Groups & Tags, sidebar Format Filter chips, Smart File Info & Hover Cards, Workspace Canvas, Split View, Focus Mode, Selection Action Bar, and Copy for AI.

---

## Connect to AI, MCP & CLI

Open **Connect to AI** from:
- Toolbar **More (`...`)** menu
- `Cmd+K` Command Palette
- **Settings > AI Connections**
- Page header **Copy for AI** dropdown
- Text **Selection Action Bar**
- Sidebar Group **Connect AI** quick action

### CLI Quick Start

```bash
folio open /path/to/report.pdf
folio mcp
folio inspect /path/to/report.pdf
folio search /path/to/spec.md "security"
folio export /path/to/spec.md html
folio convert /path/to/data.csv json
```

### Scoped Access

Set `FOLIO_MCP_SCOPE_PATHS=/abs/path/a.pdf:/abs/path/b.xlsx` to restrict `resources/list` and tool calls to specific files or workspace groups.

### Plugin Manifests

See [docs/MCP_PLUGINS.md](docs/MCP_PLUGINS.md) for the declarative `~/.config/folio/plugins/*.json` schema.

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Cmd+K` | Command Palette (includes **Connect to AI**) |
| `Cmd+,` | Open Settings drawer |
| `Cmd+O` | Open file dialog |
| `Cmd+E` | Toggle Edit Mode |
| `Cmd+S` / `Cmd+Shift+S` | Save (with `.folio-backups/`) / Save As |
| `Cmd+Shift+E` | Export / Batch ZIP Export |
| `Cmd+Shift+F` | Global Search across files |
| `Cmd+Shift+G` | Toggle Workspace Canvas |
| `Cmd+Shift+T` | Toggle Document Tools |
| `Cmd+Shift+J` | Toggle Document Chat |
| `Cmd+I` | Smart File Info |
| `Cmd+/` | Keyboard Shortcuts |

---

## Install & Sharing

### End Users (DMG)

See [docs/SHARING.md](docs/SHARING.md) for DMG download, dragging to Applications, notarized Gatekeeper guidance, and the fallback first-open note.

### Local Build from Source

Prerequisites: macOS 13+, Node.js 22+, and Rust (`rustup`).

```bash
npm ci
npm run typecheck
npm run build
node --test tests/reliability.test.mjs
cargo test --workspace
cargo check --manifest-path src-tauri/Cargo.toml --no-default-features --features oss
```

---

## Privacy & Security

Folio is strictly local-first with zero telemetry. Nothing leaves your Mac unless you explicitly enable an external AI endpoint or invoke `folio-mcp` from an external client. Optional API keys and saved signatures are stored only in macOS Keychain. See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md).

---

## License & Acknowledgements

Dual-licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE) at your option (full combined text in [LICENSE](LICENSE)).

Copyright (c) 2026-2027 Omkar Sonawane / edenbuilds.

See [NOTICE](NOTICE) and [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) (synced with [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)) for complete dependency inventories and project attributions.
