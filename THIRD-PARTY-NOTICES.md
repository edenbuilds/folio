# Third-Party Notices

This file documents third-party dependency licenses verified from lockfiles in this repository.

- **JavaScript / npm:** Generated from `package-lock.json` on 2026-12-31.
- **Rust / Cargo:** See `Cargo.lock` for the resolved dependency tree. Generate full per-crate license texts via `cargo about generate` before publishing a public release.

## Direct & Bundled JavaScript Dependencies (Verified from `package-lock.json`)

| Package | Version | License | Notes |
| --- | --- | --- | --- |
| `@fontsource-variable/plus-jakarta-sans` | locked in `package-lock.json` | OFL-1.1 | Local UI font, license bundled in `public/Plus-Jakarta-Sans-LICENSE.txt` |
| `@tanstack/react-virtual` | locked in `package-lock.json` | MIT | Virtualized grid |
| `@tauri-apps/api` | `2.13.0` | Apache-2.0 OR MIT | Tauri IPC runtime |
| `@tauri-apps/plugin-dialog` | `2.9.0` | MIT OR Apache-2.0 | Native file picker binding |
| `dompurify` | `3.5.3` | (MPL-2.0 OR Apache-2.0) | Choose Apache-2.0 for permissive bundle compatibility |
| `pdfjs-dist` | `5.7.284` | Apache-2.0 | Bundled PDF.js worker (`pdf.worker.min.mjs`) |
| `react` / `react-dom` | locked in `package-lock.json` | MIT | UI runtime |

### Compliance Obligation Notes

- **Apache-2.0 packages** (including `pdfjs-dist`, `dompurify` under Apache-2.0 option): preserve copyright notices and include a copy of the Apache-2.0 license (`LICENSE-APACHE`) inside distributed app bundles (`Contents/Resources/`).
- **MIT packages**: preserve copyright and permission notices (`LICENSE-MIT`).
- **Build-time devDependencies** (e.g., `@tauri-apps/cli`, `vite`, `typescript`, `esbuild`) are not bundled into the distributed runtime except any small runtime shims copied by Vite.
- Notice `package-lock.json` lists `@napi-rs/canvas-*` (MIT) as optional dependencies of `pdfjs-dist` for Node usage; they are not bundled in the browser/WKWebView output.

## Direct Rust Dependencies Declared in `Cargo.toml` (Transitive Audit Pending)

| Crate | Declared Version | Status |
| --- | --- | --- |
| [firecrawl/pdf-inspector](https://github.com/firecrawl/pdf-inspector) | `1.27.2` | MIT License. Used directly in `folio-core` without optional features for PDF inspection and Markdown extraction. |
| `calamine` | `0.38` | Audit transitive tree after generating `Cargo.lock` |
| `csv` | `1.4` | Audit transitive tree after generating `Cargo.lock` |
| `comrak` | `1.4` | Audit transitive tree after generating `Cargo.lock` |
| `zip` | `9.10` | Audit transitive tree after generating `Cargo.lock` |
| `quick-xml` | `0.43` | Audit transitive tree after generating `Cargo.lock` |
| `tauri` | `2.13` | Audit transitive tree after generating `Cargo.lock` |
| `tauri-plugin-dialog` | `2.5` | Audit transitive tree after generating `Cargo.lock` |
| `tauri-plugin-updater` (`oss` only) | `2.14` | Audit transitive tree after generating `Cargo.lock` |
| `window-vibrancy` (`oss` only) | `0.9` | Audit transitive tree after generating `Cargo.lock` |
| `serde` / `serde_json` / `thiserror` / `uuid` / `base64` | workspace | Audit transitive tree after generating `Cargo.lock` |

Do not invent transitive licenses or copyright headers. Regenerate the complete Rust + JS attribution bundle inside CI before creating a public release.

## Reference Project License Audit (Round 3, Pass C: Document Tools Panel)

Folio is dual-licensed under `MIT OR Apache-2.0`. The Tools Panel was audited against four external reference projects to guarantee zero copyleft or proprietary code enters this repository:

| Reference Project | License | Decision & Implementation |
| --- | --- | --- |
| `iib0011/omni-tools` | MIT | Zero source code copied. Relevant text, JSON, CSV, and image utilities are implemented cleanly in pure TypeScript (`src/lib/docTools.ts`) and HTML5 Canvas. |
| `jgm/pandoc` | GPL-2.0 | **Never bundled or reused.** Zero code copied. Folio only performs optional runtime detection of a user-installed external `pandoc` binary on `PATH` (via `detect_pandoc` and `convert_with_pandoc` in `src-tauri/src/commands.rs`, using direct process arguments with no shell interpolation). |
| `Stirling-Tools/Stirling-PDF` | Mixed MIT + Proprietary | **Never copied.** Zero code reused. PDF merge, split, rotate, delete, compress, watermark, sign, images-to-PDF, text extraction, and page-to-PNG rendering are implemented cleanly in `src/lib/pdfTools.ts` using Folio's existing `pdf-lib` (MIT) and `pdfjs-dist` (Apache-2.0) dependencies. |
| `bzsanti/oxidizePdf` | MIT | Verified MIT, not added as a dependency because existing `pdf-lib` (MIT) and `pdfjs-dist` (Apache-2.0) already handle all required PDF operations cleanly without duplicating crate weight. |

All bundled PDF dependencies in `package-lock.json` (`pdf-lib` under MIT, `pdfjs-dist` under Apache-2.0) remain permissively licensed and compatible with `MIT OR Apache-2.0`.

## Pass D references

- [mindsurf0176/opendocs](https://github.com/mindsurf0176/opendocs) (MIT License) provided English-only feature inspiration. No code or assets were included.
- [bhaskatripathi/pdfGPT](https://github.com/bhaskatripathi/pdfGPT/blob/main/LICENSE.txt) (MIT License) was reviewed for licensing only. Zero code reused.

### firecrawl/pdf-inspector

MIT License

Copyright (c) 2026 Firecrawl

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
