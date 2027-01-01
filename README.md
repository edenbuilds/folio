<p>
  <img alt="Folio logo" src="assets/brand/folio-logo-master.svg" width="84" height="84" />
</p>

# Folio

[![Version: 0.3.3](https://img.shields.io/badge/version-0.3.3-3760F9.svg)](CHANGELOG.md)
[![License: MIT OR Apache-2.0](https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-17161B.svg)](LICENSE)
[![Platform: macOS 13+](https://img.shields.io/badge/platform-macOS%2013%2B-17161B.svg)](#install)
[![Rust](https://img.shields.io/badge/rust-edition%202024-3760F9.svg)](Cargo.toml)
[![Tauri v2](https://img.shields.io/badge/tauri-v2-17161B.svg)](src-tauri/Cargo.toml)

A fast, lightweight, strictly local-first macOS document viewer, editor, annotator, PDF E-Sign studio, and bundled stdio MCP server for Markdown, Word, Excel/CSV, PowerPoint, PDFs, JSON, ZIP archives, and Images.

Open daily files on a Finder double-click without waiting on Microsoft Office, LibreOffice, or VS Code.

> **Status:** `v0.3.3`. Combines a >50% UI declutter and Calm redesign with the Trust release: bundled signed universal `folio-mcp` sidecar, unsandboxed direct OSS builds with Hardened Runtime, deny-by-default MCP file approval, atomic no-clobber ZIP export, signed auto-updates (OSS only), bundled sample files, and full CI/local verification scripts.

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

## What's New in `v0.3.3`

- **Calm UI Declutter (>50% reduction in always-visible controls):** One clean top bar, document-only left sidebar (hidden on Home), single drop area and Recents list on Home, neutral format badges (lime reserved for citations and the logo), macOS system typography with Geist headings, `A, B, C...` spreadsheet headers with sheets strictly in the sidebar, advanced tools tucked cleanly behind `Cmd+K`, and a single **Experimental features** toggle (default OFF). See [docs/declutter-audit.md](docs/declutter-audit.md).
- **Bundled `folio-mcp` Sidecar:** Shipped directly inside `Folio.app/Contents/MacOS/folio-mcp` as a universal (`arm64` + `x86_64`) binary signed with Developer ID, Hardened Runtime, and timestamp (no App Sandbox on the direct helper so MCP clients can launch it over stdio).
- **Real Client Config Writing (Direct OSS):** Direct OSS builds drop App Sandbox while retaining Hardened Runtime so **Connect to AI** updates real config files (such as Claude Desktop) with timestamped `.folio-backup` files and preserved permissions. Existing sandbox container data is migrated once, non-destructively. Mac App Store builds remain strictly sandboxed.
- **Deny-by-Default MCP Scope (Breaking):** `FOLIO_MCP_SCOPE_PATHS` (or `--scope` on the CLI) must explicitly approve files. Unset, empty, or invalid scopes deny all reads, searches, listings, resources, prompts, and exports. `export_zip` requires an explicit `FOLIO_MCP_EXPORT_DIR`, validates canonical destinations, and uses atomic no-clobber writes.
- **Signed Auto-Updates (OSS only):** Tauri v2 updater configured with minisign verification against GitHub Releases (`latest.json`). Supports daily automatic checks (toggleable in Settings) and manual **Check for Updates...** from the macOS menu bar, Settings, More menu, and `Cmd+K`, with calm offline/error notices and unsaved-tab warnings. Absent from Mac App Store builds.
- **Bundled Sample Files:** Three small original self-contained files (`Welcome to Folio.md`, `Folio sample.csv`, and a two-page `Folio sample.pdf`, under 10 KB total) are bundled in app resources, shown on Home on a clean install, searchable via `Cmd+K` ("Open Sample"), and copied no-clobber into user app data when opened so edits never modify the app bundle.
- **Universal DMG & Verification Scripts:** `.github/workflows/ci.yml` and `release.yml` run frontend tests, Rust workspace tests (including `folio-mcp`), and build one ULFO-compressed universal DMG with an `/Applications` symlink. `scripts/verify-release-local.sh` provides a full local verification equivalent.

---

## Features by Format

- **Markdown (`.md`, `.mdx`, `.markdown`):** GFM tables, alerts, task lists, lazy-loaded KaTeX math, lazy-loaded Mermaid diagrams, 6 editorial themes, split/Tiptap editing, scoped Custom CSS (Experimental), styled HTML export, and print-to-PDF.
- **Spreadsheets (`.csv`, `.tsv`, `.xls`, `.xlsx`, `.xlsm`, `.ods`):** Sparse byte-offset CSV indexing with virtualized scrolling (`@tanstack/react-virtual`), `A, B, C...` column headers, multi-sheet Excel/ODS parsing via `calamine`, sidebar sheet switching, and editing/saving.
- **Word Documents (`.docx`):** Pure-Rust `zip` + `quick-xml` reader/editor with headings, tables, inline styles, and zip-slip / decompression guards.
- **PDF (`.pdf`):** Byte-range streaming via `docstream://`, local `pdf-inspector` classification and Markdown extraction, PII redaction scan, annotations, and local E-Sign with SHA-256 audit trail.
- **PowerPoint (`.pptx`), JSON/GeoJSON, ZIP Archives, Images:** Slide viewer/editor, JSON tree/editor with schema validation & YAML/CSV/XLSX conversion, safe ZIP inspection & batch export, and image inspector/editor.

---

## Connect to AI, MCP & CLI

Open **Connect to AI** from the toolbar **Ask / Connect** button, **More (`...`)** menu, `Cmd+K` Command Palette, or **Settings > AI Connections**.

### Scoped Access (Required)

`folio-mcp` denies access by default. Set explicit file paths via `FOLIO_MCP_SCOPE_PATHS` (colon-separated) or `--scope`, and set `FOLIO_MCP_EXPORT_DIR` to authorize `export_zip` output. Existing unscoped client configs must be reconnected in Folio.

```bash
FOLIO_MCP_SCOPE_PATHS="/abs/path/a.pdf:/abs/path/b.md" folio-mcp --json search "Harbor Lantern"
```

### CLI Quick Start

```bash
folio open /path/to/report.pdf
folio mcp
folio inspect /path/to/report.pdf
folio search /path/to/spec.md "security"
folio export /path/to/spec.md html
folio convert /path/to/data.csv json
```

### Plugin Manifests

See [docs/MCP_PLUGINS.md](docs/MCP_PLUGINS.md) for the declarative `~/.config/folio/plugins/*.json` schema.

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Cmd+K` | Command Palette (commands, tools, and "Open Sample") |
| `Cmd+P` | Quick Switcher (open tabs, recents, samples) |
| `Cmd+,` | Open Settings drawer |
| `Cmd+O` | Open file dialog |
| `Cmd+E` | Toggle Edit Mode |
| `Cmd+S` / `Cmd+Shift+S` | Save (with `.folio-backups/`) / Save As |
| `Cmd+Shift+E` | Export / Batch ZIP Export |
| `Cmd+Shift+F` | Global Search across files |
| `Cmd+Option+0` | Toggle Right Inspector |
| `Cmd+I` | Smart File Info |
| `Cmd+/` | Keyboard Shortcuts |

---

## Install & Verification

### End Users (Universal DMG)

Download the single signed, notarized `Folio-0.3.3-universal.dmg` (supports Apple Silicon `arm64` and Intel `x86_64`) from GitHub Releases and drag **Folio** into **Applications**. See [docs/SHARING.md](docs/SHARING.md).

### Local Build & Verification from Source

Prerequisites: macOS 13+, Node.js 22+, and Rust (`rustup`).

```bash
npm ci
npm run typecheck
npm run build
node --test tests/*.test.mjs
cargo test --workspace --locked
./scripts/verify-release-local.sh
```

To verify a built universal DMG locally (size < 10 MB, read-only mount, `lipo -archs` for `arm64` + `x86_64` on both binaries, `codesign`, `spctl`, and `folio-mcp` smoke test):

```bash
./scripts/verify-release-local.sh --dmg /path/to/Folio-0.3.3-universal.dmg
```

---

## Privacy & Security

Folio is strictly local-first with zero telemetry. Nothing leaves your Mac unless you explicitly enable an external AI endpoint, invoke `folio-mcp` from an external client, or check for signed updates on the direct OSS build. Optional API keys and saved signatures are stored only in macOS Keychain.

To report a security vulnerability privately, see [SECURITY.md](SECURITY.md) or email `omkar@affiniti.tech`.

---

## License & Acknowledgements

Dual-licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE) at your option (full combined text in [LICENSE](LICENSE)).

Copyright (c) 2026-2027 Omkar Sonawane / edenbuilds.

See [NOTICE](NOTICE) and [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) (synced with [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)) for complete dependency inventories and project attributions.
