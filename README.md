<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/folio-lockup-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/brand/folio-lockup-light.svg" />
  <img alt="folio" src="docs/brand/folio-lockup-light.svg" height="52" />
</picture>


[![License: MIT OR Apache-2.0](https://img.shields.io/badge/license-MIT%20OR%20Apache--2.0-blue.svg)](LICENSE)
[![Platform: macOS 13+](https://img.shields.io/badge/platform-macOS%2013%2B-black.svg)](#install)
[![Rust](https://img.shields.io/badge/rust-edition%202024-orange.svg)](Cargo.toml)
[![Tauri v2](https://img.shields.io/badge/tauri-v2-24C8DB.svg)](src-tauri/Cargo.toml)

A tiny (`16.0 MiB` with full multi-format editing; `8.8 MB` viewer-only v0.1.0) open-source macOS document viewer, editor, and local MCP server for Markdown, Word, Excel/CSV, PowerPoint, PDFs, and Images.

Open daily files on a Finder double-click without waiting on Microsoft Office, LibreOffice, or VS Code.

> **Status:** Release (`v0.2.1`): full viewing and editing across Markdown, DOCX, XLSX/CSV, PPTX, PDF, and Images with refreshed macOS HIG chrome and verified WKWebView screenshots. See [docs/EDITING_STACK.md](docs/EDITING_STACK.md) and [THIRD_PARTY_LICENSES](THIRD_PARTY_LICENSES). Source builds cleanly on macOS `arm64`. Signed/notarized universal DMG, Homebrew cask, and Mac App Store builds are on the roadmap below.

---

## Screenshots (`v0.2.1`)

All screenshots below are real-app macOS WKWebView captures (`docs/screenshots/marketing-1440/` and `docs/screenshots/raw/`).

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

| True Dark Mode | Settings & Themes |
|---|---|
| ![True dark mode Markdown view](docs/screenshots/marketing-1440/11-dark-mode.png) | ![Settings drawer with theme presets and typography controls](docs/screenshots/marketing-1440/13-settings.png) |

More captures: [CSV](docs/screenshots/marketing-1440/06-csv.png) · [PPTX](docs/screenshots/marketing-1440/07-pptx.png) · [Image Inspector](docs/screenshots/marketing-1440/08-image.png) · [Split Markdown Editor](docs/screenshots/marketing-1440/09-edit-mode.png)

---

## Why Folio Exists

Opening a quick CSV, DOCX, or Markdown spec shouldn't spin up a 2 GB office suite. Folio pairs a pure-Rust parser core (`folio-core`) with a thin Tauri v2 shell and React 19 UI, keeping the release app bundle around the size of Apple Preview.

| Application | Installed Size | Main Executable |
|---|---:|---:|
| **Folio** (`0.2.1`, `arm64` release, full viewer + editor) | **16.0 MiB** | 16.0 MiB |
| **Folio** (`0.1.0`, `arm64` release, viewer-only) | **8.8 MB** | 8.6 MB |
| Apple Preview (`11.0`) | 7.6 MiB | 6.3 MiB |
| Microsoft Excel (`16.33`) | 1.74 GiB | 80.0 MiB |
| Microsoft Word (`16.33`) | 2.08 GiB | 38.6 MiB |

See [BENCHMARKS.md](BENCHMARKS.md) for host details and reproduction scripts, and [docs/brand/BRAND.md](docs/brand/BRAND.md) for the brand kit and icon assets.

---

## Features by Format

- **Markdown (`.md`, `.mdx`, `.markdown`):** GFM tables, alerts, task lists, lazy-loaded KaTeX math, lazy-loaded Mermaid diagrams, 6 editorial themes, typography controls, scoped Custom CSS, and one-click **Copy Styled HTML** (for Mail, Notion, Substack, and rich-text editors) plus print-to-PDF.
- **Spreadsheets (`.csv`, `.tsv`, `.xls`, `.xlsx`, `.xlsm`, `.ods`):** Sparse byte-offset CSV indexing with virtualized scrolling (`@tanstack/react-virtual`) and multi-sheet Excel/ODS parsing via `calamine`.
- **Word Documents (`.docx`):** Pure-Rust `zip` + `quick-xml` reader with headings, paragraphs, tables, basic inline styles, and safe raster image handling with zip-slip and decompression guards.
- **PDF (`.pdf`):** Byte-range streaming over a custom `docstream://` protocol to a self-hosted local `pdfjs-dist` worker.
- **In-Memory Draft Mode:** Lazy-loaded Tiptap editor on Markdown files so you can draft edits without mutating read-only originals, then copy HTML or ProseMirror JSON.
- **Document Chat** searches the current tab, open tabs or Workspace Canvas offline. Select an excerpt to jump to its page, section, slide or sheet. In OSS, enable a model to discover local Ollama models or configure an OpenAI-compatible endpoint. Send shares your question and matching excerpts with the selected model. API keys are stored only in macOS Keychain. Model connections are off at launch and excluded from Mac App Store builds.

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Cmd+,` | Open Settings drawer (6 editorial themes, font size, line height, width, accent, table density, scoped Custom CSS) |
| `Cmd+O` | Open file dialog |
| `Cmd+E` | Toggle Edit Mode (Markdown, DOCX, XLSX/CSV, PPTX, PDF, Images) |
| `Cmd+S` / `Cmd+Shift+S` | Save (auto-backup original to `.folio-backups/`) / Save As |
| `Cmd+T` / `Cmd+W` / `Cmd+1..9` | New tab / Close tab / Switch tab |
| `Cmd+F` | Find in document |
| `Cmd++` / `Cmd+-` / `Cmd+0` | Zoom in / out / reset |
| `Cmd+G` | Jump to page, slide, row, or heading |
| `Cmd+\\` | Toggle TOC / Thumbnails / Sheets sidebar |
| `Cmd+Shift+D` | Cycle System / Light / Dark appearance |
| `Space` / `Shift+Space` | Quick Look page scroll / slide advance / image zoom toggle |
| `Cmd+/` | Keyboard shortcuts cheat-sheet |
| `Cmd+Shift+J` | Toggle Document Chat |

---

## `folio-mcp` (MCP Server & CLI)

Folio ships with a standalone `2.4 MB` Rust binary, `folio-mcp`, that exposes `folio-core` over stdio Model Context Protocol (`initialize`, `tools/list`, `tools/call`) as well as a `--json` CLI. Your AI coding tools can inspect and query local documents safely without spinning up a browser or external service.

**Available MCP tools:**
- `folio_open_summary`
- `folio_read_section`
- `folio_query_sheet`
- `folio_search_document`
- `folio_export_styled_html`

### Configuration (Claude Desktop, Cursor, Zed, T3 Code)

Add `folio` to your MCP server config after installing `~/.local/bin/folio-mcp`:

```json
{
  "mcpServers": {
    "folio": {
      "command": "/Users/<you>/.local/bin/folio-mcp"
    }
  }
}
```

### CLI Usage

```bash
folio-mcp --json summary /path/to/document.md
folio-mcp --json query /path/to/data.csv --limit 25
```

---

## Install

### One-Click Local Install (from a built checkout)

Double-click `Install Folio.command` (no `sudo` required) or run it in Terminal:

```bash
./"Install Folio.command"
```

This installs `/Applications/Folio.app`, registers Finder file types via LaunchServices, installs `~/.local/bin/folio-mcp`, and opens the bundled sample document.

### Build from Source

Prerequisites: macOS 13+, Node.js 22+, and Rust (`rustup`).

```bash
# Install dependencies and build frontend
npm ci
npm run build

# Run Rust tests
cargo test -p folio-core -p folio-mcp

# Run dev app
npm run tauri dev

# Build release app (open-source feature set or sandboxed MAS feature set)
npm run tauri build -- --config src-tauri/tauri.oss.conf.json --bundles app -- --locked --no-default-features --features oss
npm run tauri build -- --bundles app -- --locked --no-default-features --features mas

# Sign the native Developer ID app and DMG. Add --universal for both Mac architectures.
scripts/sign-and-notarize-oss.sh

# Build standalone folio-mcp binary
cargo build --release -p folio-mcp
```

---

## Architecture

- **`crates/folio-core`**: Pure Rust with zero Tauri dependencies. Handles format detection (`types.rs`), zip-slip and decompression limits (`security.rs`), Markdown (`comrak`), CSV/TSV sparse indexing (`csv`), Excel/ODS (`calamine`), DOCX (`zip` + `quick-xml`), and PDF byte-range reading (`pdf.rs`).
- **`crates/folio-mcp`**: Standalone stdio MCP server and `--json` CLI built directly on `folio-core`.
- **`src-tauri`**: Thin Tauri v2 desktop host with mutually exclusive Cargo features:
  - `oss`: optional updater when `plugins.updater` is configured (`tauri-plugin-updater`), optional `window-vibrancy`, and BYOK AI (`reqwest` + `security-framework`).
  - `mas`: strictly public Apple APIs, `macOSPrivateApi: false`, pure offline App Sandbox build with no updater, network client, or Keychain client.
- **`src/`**: React 19 + TypeScript + Vite frontend with `@tanstack/react-virtual`, DOMPurify, self-hosted `pdfjs-dist`, lazy-loaded KaTeX/Mermaid/Tiptap chunks, theme presets, and a headless extension registry.

For full engineering context, verified checks, and next tasks, see [docs/HANDOFF.md](docs/HANDOFF.md).

---

## Privacy & Security

- **Direct distribution:** The signing script uses an installed Developer ID Application identity and the `folio` notarytool profile (override with `NOTARY_PROFILE`). Without a usable profile, it prints the signed artifact paths and later submission steps.
- **Sandboxed editing:** The direct build can write user-selected files. Find first-save backups in `~/Library/Containers/app.folioviewer.mac/Data/Library/Application Support/Folio/.folio-backups/` using Finder’s Go to Folder.

- **Offline by default:** Core document rendering runs 100% locally with no telemetry, no analytics, and no required cloud account.
- **Safe parsing:** Archive-based formats (`.docx`, `.xlsx`, `.ods`) enforce zip-slip and decompression-ratio guards in `folio-core`.
- **Keychain-only secrets:** In `oss` builds, optional BYOK API keys are stored only in macOS Keychain.
- **Sandboxed MAS profile:** The `mas` build compiles without `reqwest`, `security-framework`, updater plugins, or private macOS APIs, using read-only user-selected file access under App Sandbox.

See [SECURITY.md](SECURITY.md) for the security model and vulnerability reporting.

---

## Honest Roadmap & Known Gaps

Folio `v0.1.0` is an early build. Known gaps being worked on next:

- **DOCX fidelity:** Bulleted/numbered lists, explicit off flags (`w:val="0"` for bold/italic), tracked changes/deletions, and nested or merged table cells need fuller support and real-world document regression tests.
- **PDF viewer:** Add selectable text layer, in-document search, and a thumbnail sidebar.
- **Large spreadsheets:** Move heavy workbook loads off the main path so wide `.xlsx` files never stall the UI.
- **Interactive GUI & sandbox verification:** Complete end-to-end Finder double-click testing across all 5 formats under App Sandbox, plus runtime tests of `oss` BYOK Keychain flows.
- **Distribution:** Universal (`arm64` + `x86_64`) binary, Apple Developer ID signing and notarization, signed GitHub Releases, Homebrew cask tap, and Mac App Store submission.
- **License audit & hardening:** Review 5 transitive `MPL-2.0` Cargo dependencies in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md), bound `folio-mcp` stdin line length, and tighten scoped CSS / path checks.

---

## Documentation

- [CHANGELOG.md](CHANGELOG.md)
- [docs/HANDOFF.md](docs/HANDOFF.md)
- [BENCHMARKS.md](BENCHMARKS.md)
- [SECURITY.md](SECURITY.md)
- [CONTRIBUTING.md](CONTRIBUTING.md)
- [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)
- [distribution/DISTRIBUTION-AUDIT.md](distribution/DISTRIBUTION-AUDIT.md)
- [distribution/RELEASE-CHECKLIST.md](distribution/RELEASE-CHECKLIST.md)

---

## Contributing & License

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

Dual-licensed under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE) at your option (see [LICENSE](LICENSE)).
