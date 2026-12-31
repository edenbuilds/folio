# Engineering Handoff Context (v0.1.0)

This document captures the current architecture, verified checks, honest gaps, and immediate next engineering tasks for Folio.

## Architecture
- **`crates/folio-core`**: Pure Rust, zero Tauri deps. Format detection (`types.rs`), zip-slip/decompression guards (`security.rs`), Markdown (`comrak`), CSV sparse byte-offset index + Excel/ODS (`csv`, `calamine`), DOCX (`zip` + `quick-xml`), PDF byte-range reader (`pdf.rs`).
- **`crates/folio-mcp`**: Standalone stdio MCP server (`initialize`, `tools/list`, `tools/call`) + `--json` CLI reusing `folio-core` (`folio_open_summary`, `folio_read_section`, `folio_query_sheet`, `folio_search_document`, `folio_export_styled_html`).
- **`src-tauri`**: Thin Tauri v2 shell with mutually exclusive Cargo features:
  - `oss`: updater (`tauri-plugin-updater`) + optional `window-vibrancy` + `tauri/macos-private-api` + `byok` (`reqwest` + `security-framework`).
  - `mas`: strictly public Apple APIs, `macOSPrivateApi: false`, pure offline (no updater, optional vibrancy, `reqwest`, or `security-framework`).
- **`src/`**: React 19 + TypeScript + Vite (`@tanstack/react-virtual`, DOMPurify, self-hosted `pdfjs-dist` worker over `docstream://`). Themes (`src/themes/presets.ts`, `SettingsDrawer.tsx`), headless extension registry (`src/extensions/registry.ts`), Copy Styled HTML (`src/lib/exportHtml.ts`), lazy-loaded KaTeX/Mermaid (`RichHtmlViewer.tsx`), lazy-loaded Tiptap draft editor (`TiptapEditor.tsx`), and BYOK drawer (`AiDrawer.tsx`).

## What Is Verified (macOS 26.6.2, Apple M5, Rust 1.101.0)
- `cargo +stable test -p folio-core -p folio-mcp`: 9/9 passed (7 core + 2 MCP).
- `cargo +stable clippy -p folio-core -p folio-mcp --all-targets -- -D warnings`: 0 warnings.
- `cargo +stable check -p folio --no-default-features --features mas` and `--features oss`: both clean, 0 warnings.
- `MAS_DIRECT_DEPS_CLEAN`: confirmed `tauri-plugin-updater`, optional `window-vibrancy v0.9`, `reqwest`, `security-framework`, and `macos-private-api` absent from `mas` graph.
- `npm run build` (`tsc --noEmit && vite build`): clean, lazy-split chunks.
- Release `target/release/bundle/macos/Folio.app` (`arm64`, `mas`): built cleanly (`8.8M`).
- Release `target/release/folio-mcp`: built cleanly (`2.4M`), smoke-tested `--json summary` and `--json query`.
- `actionlint` (with `shellcheck`): clean across all 4 workflows.
- `./scripts/release-preflight.sh --dry-run`: `PASS=28 WARN=4 FAIL=0`.

## Honest Gaps & Audit Targets (Not Yet Verified)
1. **DOCX fidelity:** Fix bulleted/numbered lists, explicit off flags (`w:val="0"` for bold/italic), tracked deletions, and nested/merged table cells; test on real-world legal and business DOCX files.
2. **PDF viewer:** Add text selection layer, in-document search, and thumbnail sidebar.
3. **Interactive sandboxed GUI smoke test:** Verify opening `.md`, `.csv`, `.xlsx`, `.docx`, `.pdf` inside a sandboxed `.app` via Finder double-click (cold start + `RunEvent::Opened`), `docstream://` + `pdfjs-dist` range requests on `WKWebView`, `Cmd+E` Tiptap, KaTeX, Mermaid under CSP, and Copy Styled HTML paste fidelity.
4. **Release `oss` build + `byok` live test:** Run full `tauri build --features oss` and test macOS Keychain save/read/delete and Ollama/HTTPS endpoint calls at runtime.
5. **Universal binary & signing:** Build `arm64` + `x86_64` universal binary, install Developer ID / Apple Distribution certificates in Keychain, replace `YOUR_TEAM_ID` in `src-tauri/Entitlements.plist`, and set up notarization (`notarytool`).
6. **Security & license hardening:** Audit 5 transitive `MPL-2.0` Cargo crates (`THIRD-PARTY-NOTICES.md`), bound `folio-mcp` stdin line length, audit `sanitizeScopedCss` (`@scope` bypasses), `open_document` path trust model, and `calamine` RAM usage on wide `.xlsx` files.
7. **Screenshots & runtime benchmarks:** Capture real app screenshots into `docs/screenshots/` and measure cold-start / process-tree RSS timings in `BENCHMARKS.md`.
