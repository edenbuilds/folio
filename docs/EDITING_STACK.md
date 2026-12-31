# Folio Editing & Viewing Stack

Research date: 31 December 2026.
Policy: **Permissive open-source licenses only (MIT, Apache-2.0, BSD-2/3-Clause, ISC)**. Copyleft licenses (**AGPL-3.0**, **GPL**, **LGPL**, **MPL-2.0** server suites) are excluded so Folio stays MIT / Apache-2.0 dual-licensed without viral license obligations or heavy runtime footprints.

## Candidate Evaluation Matrix

| Category | Project / Repo | Stars | GitHub License | Last Push | npm / Crate | Unpacked Size | Decision |
| --- | --- | ---: | --- | --- | --- | ---: | --- |
| Markdown | `ueberdosis/tiptap` | 39,432 | MIT | 2026-12-31 | `@tiptap/core` 3.35.4 | 3.19 MB | **Selected** (already in bundle; WYSIWYG for MD & DOCX) |
| Markdown | `Milkdown/milkdown` | 12,166 | MIT | 2026-12-31 | `@milkdown/core` 7.28.1 | 309 KB | Rejected (redundant with Tiptap) |
| Markdown | `codemirror/dev` | 7,787 | MIT | 2026-04-15 | `@codemirror/view` 6.44.5 | 1.26 MB | Optional (raw MD source editor works cleanly without extra 1.2 MB) |
| Markdown | `ProseMirror/prosemirror` | 8,681 | MIT | 2026-04-01 | `prosemirror-view` 1.46.0 | 920 KB | Included via Tiptap core |
| Markdown (Syntax) | `highlightjs/highlight.js` | 24,000+ | BSD-3-Clause | 2026-12 | `highlight.js` | ~40 KB gz (subset) | **Selected** for fenced code highlighting |
| DOCX (Read/Write) | `folio-core` Rust OOXML (`zip` + `quick-xml`) | - | MIT / Apache-2.0 | Active | Rust workspace | 0 KB JS | **Selected** (native speed, preserves styles/media/headers/footers on round-trip) |
| DOCX (Write) | `dolanmiu/docx` | 6,045 | MIT | 2026-12-31 | `docx` 9.23.0 | 21.3 MB | Fallback only (heavy JS package vs 0 KB Rust OOXML writer) |
| DOCX (Read) | `VolodymyrBaydalka/docxjs` | 2,175 | Apache-2.0 | 2026-11-24 | `docx-preview` 0.4.1 | 955 KB | Evaluated; native Rust parser is faster and sandbox-safe |
| DOCX (Read) | `mwilliamson/mammoth.js` | 6,373 | BSD-2-Clause | 2026-12-13 | `mammoth` 1.13.1 | 1.63 MB | Evaluated; drops layout/headers/footers |
| DOCX (WYSIWYG) | `Harbour-Enterprises/SuperDoc` | 1,198 | **AGPL-3.0** | 2026-12-30 | `superdoc` 2.44.0 | 16.8 MB | **Rejected (AGPL-3.0)** |
| XLSX / CSV (Read) | `calamine` + `csv` (Rust) | - | MIT / Unlicense | Active | Cargo | 0 KB JS | **Selected** (already in `folio-core`) |
| XLSX (Round-trip Write) | `MathNya/umya-spreadsheet` | 498 | MIT | 2026-12-29 | Cargo `umya-spreadsheet` | 0 KB JS | **Selected** (reads & writes XLSX preserving styles, formulas, widths) |
| XLSX (Write) | `jmcnamara/rust_xlsxwriter` | 609 | Apache-2.0 / MIT | 2026-12-31 | Cargo | 0 KB JS | Evaluated (write-only; `umya-spreadsheet` preserves existing workbooks better) |
| XLSX (JS) | `SheetJS/sheetjs` | 36,336 | Apache-2.0 | 2024-04-18 | `xlsx` 0.18.5 | 7.32 MB | Rejected (stale npm CE release; 7.3 MB JS bloat) |
| XLSX (JS) | `exceljs/exceljs` | 15,538 | MIT | 2025-01-21 | `exceljs` 4.4.0 | 21.3 MB | Rejected (21 MB unpacked) |
| XLSX (JS) | `dream-num/univer` | 32,814 | Apache-2.0 | 2026-12-31 | `@univerjs/sheets` 1.7.0 | 5.03 MB+ | Rejected (heavy full suite; breaks <15 MB app budget) |
| XLSX (JS) | `ruilisi/fortune-sheet` | 3,766 | MIT | 2025-12-15 | `@fortune-sheet/react` 1.0.4 | 8.02 MB | Rejected (8 MB unpacked; Folio already has virtualized TanStack grid) |
| XLSX (JS) | Handsontable | - | Non-MIT (commercial) | - | - | - | **Rejected (Non-MIT)** |
| PPTX (Read/Write) | `folio-core` Rust OOXML (`zip` + `quick-xml`) | - | MIT / Apache-2.0 | Active | Rust workspace | 0 KB JS | **Selected** (native parser + round-trip slide/notes XML writer preserving themes/media) |
| PPTX (Write) | `gitbrent/PptxGenJS` | 6,528 | MIT | 2025-11-28 | `pptxgenjs` 4.0.1 | 2.54 MB | Evaluated (write-only; cannot round-trip existing decks) |
| PPTX (Editor) | `pipipi-pikachu/PPTist` | 9,572 | **AGPL-3.0** | 2026-12-27 | - | - | **Rejected (AGPL-3.0)** |
| PPTX (Read) | `501351981/pptx-preview` | 138 | ISC | 2025-10-17 | `pptx-preview` 1.0.7 | 1.72 MB | Evaluated; low maintenance & 1.7 MB JS |
| PDF (Read) | `mozilla/pdf.js` | 54,345 | Apache-2.0 | 2026-12-31 | `pdfjs-dist` 5.x | Already bundled | **Selected** (crisp HiDPI render, text selection, search, thumbnails) |
| PDF (Edit/Write) | `Hopding/pdf-lib` | 8,733 | MIT | 2024-07-17 | `pdf-lib` 1.17.1 | ~160 KB gz (lazy) | **Selected** (annotations, AcroForm fill, page rotate/reorder/delete, merge) |
| Images (Read/Edit) | Native Web Canvas + `docstream://` | - | Web Standard | - | Built-in | 0 KB | **Selected** (crop, rotate, flip, annotate, export PNG/JPEG/WebP) |
| Office Suites | `ONLYOFFICE/DocumentServer` | 7,246 | **AGPL-3.0** | 2026-11-13 | - | >500 MB | **Rejected (AGPL-3.0 + server footprint)** |
| Office Suites | `CollaboraOnline/online` | 3,427 | **MPL-2.0** (LibreOffice) | 2026-12-18 | - | >300 MB | **Rejected (server architecture + >300 MB footprint)** |

## Chosen Architecture

By keeping OOXML parsing and round-trip writing (DOCX, XLSX, PPTX, CSV) in Rust inside `folio-core`, and pairing it with MIT/Apache-2.0 browser-native editors (**Tiptap**, **PDF.js + lazy-loaded pdf-lib**, **TanStack Virtual editable grid**, **HTML5 Canvas**), Folio delivers full multi-format viewing **and** editing while keeping the macOS `.app` bundle lean and cold-open times under a second.

## Safety & Round-Trip Guarantees

1. **Non-destructive by default**: opening a file never modifies it on disk.
2. **First-save backup**: the first time a user saves changes to an existing file, Folio writes an untouched backup copy under `.folio-backups/<name>.orig.<timestamp>.<ext>` before atomically replacing the target file.
3. **Atomic writes**: all saves write to a temporary file in the same directory and rename atomically.
4. **Save As**: always writes to the chosen destination without touching the original file.
