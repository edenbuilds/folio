# Folio Competitive Analysis

*Data collected: January 1, 2027*

## Executive Summary

Folio v0.2.1 occupies a clear gap in the macOS desktop ecosystem: a single, lightweight (16.0 MiB arm64 release, ~0.1s launch), permissively licensed (MIT OR Apache-2.0) app built with Tauri v2, Rust, and React 19 that both views and edits Markdown, DOCX, XLSX/CSV, PPTX, PDF, and Images. It also ships a 2.4 MB `folio-mcp` stdio server for AI agent workflows and automatic first-save backups under `.folio-backups/` (or Application Support on sandboxed macOS builds).

Existing open-source competitors force users to pick between three compromises:
- **Single-format Markdown apps** (MarkText, Zettlr, NoteGen, MarkEdit, QLMarkdown, SoloMD) cannot open or edit Office documents, PDFs, or images.
- **Single-format PDF tools** (Sioyek, Skim) ignore Markdown, spreadsheets, decks, and Word documents.
- **Heavy Office suites** (ONLYOFFICE, LibreOffice) consume 400 MB to 900+ MB on disk, rely on copyleft licenses (AGPL-3.0 / MPL / GPL), lack Markdown and MCP support, and suffer from data-loss or startup reliability complaints.

### Where Folio Already Wins
- **Unified format coverage:** Views and edits MD, DOCX, XLSX/CSV/TSV, PPTX, PDF, and Images in one window with no mode-switching across 4 separate apps.
- **Footprint and speed:** 16.0 MiB arm64 release and ~0.1s launch vs 170 MB to 900+ MB for Electron and full Office suites.
- **Safe editing by default:** Atomic temp-file-and-rename saves plus first-save backups (`.folio-backups/`), directly addressing silent file mutation (MarkText #2189, #1354) and data loss on exit (ONLYOFFICE #1436).
- **Permissive licensing:** Dual-licensed MIT OR Apache-2.0, avoiding GPL-3.0 and AGPL-3.0 distribution constraints for teams and Mac App Store builds.
- **Built-in MCP server:** Ships a standalone 2.4 MB `folio-mcp` stdio binary alongside a full multi-format desktop editor (unlike NoteGen and SoloMD, which expose MCP for Markdown only).
- **Strict Rust parsing core:** Bounded ZIP extraction and XML parsing in `crates/folio-core` prevent zip-slip traversal and runaway memory consumption.

## Feature Matrix

| App | Formats | Edit | Size | Launch | License | macOS HIG | Command Palette | Global Search | Export | Quick Look | MCP |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Folio v0.2.1** *(v0.2.2 adds \*)* | MD, DOCX, XLSX/CSV, PPTX, PDF, Images | Yes (all formats) | 16.0 MiB (arm64) | ~0.1s | MIT OR Apache-2.0 | Yes | v0.2.2\* (`Cmd+K`) | v0.2.2\* (`Cmd+Shift+F`) | v0.2.2\* (MD, TXT, CSV, JSON, HTML, Print/PDF) | Planned | Yes (`folio-mcp`, 2.4 MB) |
| **MarkText** | MD only | Yes | ~170 MB | Slow (Electron) | MIT | Partial | Partial | Yes (folder) | HTML, PDF | No | No |
| **Zettlr** | MD only | Yes | 193.4 MB (arm64 DMG) | Slow (Electron) | GPL-3.0 | Partial | Yes | Yes (workspace) | Pandoc/PDF/DOCX/HTML | No | No |
| **NoteGen** | MD only | Yes | 24.7 MB (arm64 DMG) | Fast (Tauri) | GPL-3.0 | Partial | Partial | Yes (notes) | MD/HTML/PDF | No | Yes (MD only) |
| **Sioyek** | PDF only | No (annotations) | 40.2 MB (zip) | Fast (Qt) | GPL-3.0 | No (Qt) | Yes | Partial (library) | Annotations | No | No |
| **MarkEdit** | MD only | Yes | 3.4 MB (arm64 DMG) | Instant (Swift) | MIT | Yes (native) | Yes | In-file | Basic | Yes (`.appex`) | No |
| **ONLYOFFICE Desktop** | DOCX, XLSX, PPTX, PDF | Yes | ~400+ MB | Slow | AGPL-3.0 | No | No | No | Office, PDF, CSV | No | No |
| **QLMarkdown** | MD only | No (read-only) | Small (Swift/C++) | Instant (Quick Look) | GPL-3.0 | Yes (extension) | No | No | No | Yes (`.appex`) | No |
| **SoloMD** | MD only | Yes | ~15 MB | Fast (Tauri) | MIT | Partial | Yes | Yes | HTML, PDF | No | Yes (`solomd-mcp`) |
| **Skim** *(baseline)* | PDF only | No (annotations) | Small (Cocoa) | Fast | BSD | Yes (native) | No | In-file / Spotlight | PDF, notes | No | No |
| **LibreOffice** *(baseline)* | DOCX, XLSX, PPTX, ODF, PDF | Yes | ~900 MB+ | Slow | MPL-2.0 / GPL | No | No | No | Office, PDF, CSV, HTML | No | No |
| **Apple Preview** *(baseline)* | PDF, Images | Annotations / basic crop | 7.6 MiB (built-in) | Instant | Proprietary | Yes (native) | No | In-file | PDF, Image formats | Built-in | No |

## Verified Competitor Profiles

### 1. MarkText
- **Repo:** https://github.com/marktext/marktext
- **Metrics:** 65,505 stars | MIT | Electron/TS | ~170 MB | Last pushed 2026-12-16 | 468 open issues
- **Strengths:** Long-standing mindshare and live-preview Markdown UX.
- **Top complaints:** Modifies files simply on open (#2189), automatically strips empty lines (#1354), long-standing request for Vim bindings (#596), Electron resource overhead, Markdown-only.

### 2. Zettlr
- **Repo:** https://github.com/Zettlr/Zettlr
- **Metrics:** 14,088 stars | GPL-3.0 | Electron/TS | 193.4 MB arm64 DMG | Last pushed 2026-12-29 | 536 open issues
- **Strengths:** Academic writing features, citations, and Pandoc export pipeline.
- **Top complaints:** Heavy footprint, slow startup, Markdown-only, no native Office or PDF editing, requested git integration and backlink features (#1050, #810).

### 3. NoteGen
- **Repo:** https://github.com/codexu/note-gen
- **Metrics:** 13,185 stars | GPL-3.0 | Tauri/TS | 24.7 MB arm64 DMG | Last pushed 2026-12-27
- **Strengths:** Lightweight Tauri architecture, AI-native local-first Markdown editing, built-in MCP support.
- **Top complaints:** Toolbar bugs (#986), clipboard paste bugs (#1287), Markdown-only, GPL-3.0 licensing.

### 4. Sioyek
- **Repo:** https://github.com/ahrm/sioyek
- **Metrics:** 10,122 stars | GPL-3.0 | C++/Qt | 40.2 MB macOS zip | Last pushed 2026-12-30 | 370 open issues (last tagged release v2.0.0 in 2022)
- **Strengths:** Keyboard-first PDF reading and navigation built for academic papers.
- **Top complaints:** High memory usage on macOS (#693, #762), blank window regressions (#1155), scrollbar bugs (#1470), PDF-only.

### 5. MarkEdit
- **Repo:** https://github.com/MarkEdit-app/MarkEdit
- **Metrics:** 6,168 stars | MIT | Native Swift/macOS | 3.4 MB arm64 DMG | Last pushed 2026-12-31 | 2 open issues
- **Strengths:** Benchmark macOS HIG craft ("TextEdit for Markdown"), tiny binary, native Quick Look extension, command palette, near-zero issue backlog.
- **Limitations:** Markdown-only; no Office, PDF, or Image support; no MCP server.

### 6. ONLYOFFICE Desktop Editors
- **Repo:** https://github.com/ONLYOFFICE/DesktopEditors
- **Metrics:** 6,105 stars | AGPL-3.0 | C++/JS | ~400+ MB installed | Last pushed 2026-11-13 | 489 open issues
- **Strengths:** Broad Office compatibility across DOCX, XLSX, PPTX, and PDF forms.
- **Top complaints:** File changes lost on exit when editing on NAS (#1436), startup crashes (#2189), CSV delimiter selection when saving (#83), massive install size, no Markdown or MCP support.

### 7. QLMarkdown
- **Repo:** https://github.com/sbarex/QLMarkdown
- **Metrics:** 3,862 stars | GPL-3.0 | C++/Swift | Last pushed 2026-10-04 | 44 open issues
- **Strengths:** Dedicated macOS Quick Look extension for Markdown previewing.
- **Top complaints:** Trackpad/scrollbar scrolling broken (#102), `Cmd+C` copy broken (#177), not available on the Mac App Store (#65), read-only, Markdown-only.

### 8. SoloMD
- **Repo:** https://github.com/zhitongblog/solomd
- **Metrics:** 2,077 stars | MIT | Tauri/Rust | ~15 MB | Last pushed 2026-12-31
- **Strengths:** Same Tauri/Rust stack and size target as Folio; ships a companion `solomd-mcp` binary.
- **Top complaints:** Typora rendering parity (#836), Markdown-only (no DOCX, XLSX, PPTX, PDF, or Image support).

## Top Gaps Ranked by User Impact

1. **Command Palette (`Cmd+K`)** - shipping in v0.2.2 (this branch). Fast keyboard navigation matching MarkEdit, SoloMD, and Zettlr without cluttering the toolbar.
2. **Global Multi-File and Folder Full-Text Search (`Cmd+Shift+F`)** across MD, DOCX, XLSX, CSV, PPTX - shipping in v0.2.2 (this branch). High-value differentiator over single-format editors and heavy Office suites.
3. **Multi-Format Export (Markdown, Plain Text, CSV with custom delimiter, JSON, Styled HTML, Print/PDF)** - shipping in v0.2.2 (this branch). Directly addresses ONLYOFFICE's CSV delimiter friction (#83) and adds portable Markdown/JSON exports.
4. **Live Document Stats (word count, reading time, metadata) and Recent Files quick-switcher** - shipping in v0.2.2 (this branch). Closes everyday writing polish gaps against MarkEdit and MarkText.
5. **Native macOS Quick Look Extension (`.appex`)** - next milestone (requires Xcode extension target). Brings Finder spacebar previews matching MarkEdit and QLMarkdown without GPL/App Store hurdles.
6. **PDF Sticky Notes, Freehand Ink, and Exportable Annotations** - next milestone. Closes the gap with Skim and Apple Preview for research and review workflows.
7. **Split-Pane Side-by-Side Document View** - next milestone. Enables comparing spreadsheets, Markdown notes, and PDFs simultaneously in one window.
8. **Homebrew Cask and Mac App Store release** - next milestone. Removes friction for both developer installs and non-technical macOS users (addressing QLMarkdown #65).
