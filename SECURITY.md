# Security Policy

## Supported Versions

Folio is pre-1.0 (`0.1.0`) and not yet published as a signed release. Security fixes target the latest `main` branch and the newest tagged release once published.

| Version | Supported |
| --- | --- |
| `0.1.x` (unreleased scaffold) | Active development |

## Reporting a Vulnerability

Do not open public GitHub issues for security vulnerabilities.

- **GitHub Private Vulnerability Reporting:** Status is **not verified yet** because no remote GitHub repository is linked to this local workspace. Enable **Settings -> Code security -> Private vulnerability reporting** when creating the remote repository.
- **Fallback contact:** Update this section with a dedicated monitored security email before publishing the first public release.

Include reproduction steps, file type, synthetic proof-of-concept file (no personal data), affected build (`oss` or `mas`), and macOS version.

## Threat Model: Processing Untrusted Local Files

Folio opens arbitrary local files chosen by the user or handed off by Finder. Parsing complex binary and XML formats carries real risk; **do not assume arbitrary documents are completely safe to parse.**

### Implemented Protections (Verified in Source Only; Rust Tests Not Yet Executed Locally)

- **Opaque session IDs:** `open_document` registers a canonicalized regular file (`validate_input_file` in `crates/folio-core/src/security.rs`) and issues a random UUID `doc_id`. Subsequent `read_sheet_page`, `get_metadata`, `close_document`, and `docstream://` requests accept only registered `doc_id` tokens.
- **Archive traversal protection (DOCX):** `safe_zip_entry_path` rejects Unix symlinks, backslashes, null bytes, and parent/root/prefix components using `zip::read::ZipFile::enclosed_name`.
- **ZIP decompression budgets (DOCX):** Bounded `take()` reads enforce `MAX_ZIP_ENTRY_BYTES` (32 MiB), `MAX_ZIP_TOTAL_BYTES` (160 MiB), `MAX_ZIP_ENTRIES` (4,096), `MAX_ARCHIVE_FILE_BYTES` (250 MiB), and `MAX_EMBEDDED_IMAGE_BYTES` (8 MiB). Header-claimed sizes are not trusted alone.
- **DOCX external relationships:** Only archive-local PNG, JPEG, GIF, and WebP images referenced inside `word/_rels/document.xml.rels` (without `..` or leading `/`) are embedded. SVG, WMF, EMF, and remote URLs are ignored.
- **Spreadsheet memory limits:** `MAX_SHEET_ROWS` (1,000,000), `MAX_PAGE_SIZE` (500), and `MAX_ARCHIVE_FILE_BYTES` (250 MiB). CSV/TSV files use a sparse byte-offset index (every 1,000 rows) to avoid loading the entire file into RAM. Macro execution is disabled (`calamine` reads cell values only and never evaluates VBA macros).
- **Markdown and MDX handling:** `comrak` runs with `render.r#unsafe = false`, escaping raw HTML and unsafe URL schemes. MDX is parsed as inert Markdown/GFM text; JSX components are never executed.
- **Frontend sanitization and CSP:** `src/lib/sanitize.ts` runs DOMPurify with strict tag/attribute allowlists (`script`, `style`, `iframe`, `object`, `embed`, `svg`, `math` forbidden; links limited to `#`, `http:`, `https:`, `mailto:`; images limited to allowlisted raster `data:` URIs and `docstream://`). `src-tauri/tauri.conf.json` sets a restrictive CSP with `object-src 'none'`, `base-uri 'none'`, and `frame-src 'none'`.
- **PDF bounds:** `MAX_PDF_BYTES` (1 GiB). PDF bytes are served via `docstream://` in bounded HTTP `Range` chunks (4 MiB default range, 16 MiB initial un-ranged cap) into a self-hosted `pdfjs-dist` worker. Remote font/CMap/script fetches are blocked by CSP.

### Distribution Differences (Direct OSS vs. Mac App Store)

| Aspect | Direct OSS (`--features oss`) | Mac App Store (`--features mas`) |
| --- | --- | --- |
| App Sandbox | Disabled (`Entitlements.direct.plist`, Hardened Runtime enabled) | Enabled (`Entitlements.plist`) |
| Bundled `folio-mcp` helper | Signed with Developer ID + Hardened Runtime + timestamp (no App Sandbox so MCP clients can launch it over stdio) | Bundled and signed inside the sandboxed app package |
| MCP access control | Deny-by-default: requires explicit `FOLIO_MCP_SCOPE_PATHS`; `export_zip` requires `FOLIO_MCP_EXPORT_DIR` and uses atomic no-clobber writes | Same core deny-by-default `folio-mcp` rules |
| Network client entitlement | Enabled (for updater) | Enabled only for WKWebView XPC helpers (`Entitlements.plist`); app stays offline |
| Updater plugin | Included (`tauri-plugin-updater`) | **Stripped at compile time** |
| Native vibrancy / private API | Optional (`window-vibrancy`, `macOSPrivateApi: true`) | **Stripped at compile time** (`macOSPrivateApi: false`) |
| Signing & trust | Developer ID + Hardened Runtime + Notarization | Apple Distribution + Provisioning Profile + App Review |

### App Sandbox and Known Limitations

- The direct OSS build drops App Sandbox (while keeping Hardened Runtime enabled) so **Connect to AI** can update real client config files such as `~/Library/Application Support/Claude/claude_desktop_config.json`. Existing data from older sandbox containers (`~/Library/Containers/app.folioviewer.mac/Data`) is migrated once, non-destructively, leaving the old container intact.
- The Mac App Store build keeps App Sandbox enabled. App Sandbox limits filesystem reads to user-selected files and Finder-opened URLs, but it does **not** protect against bugs inside parsers or `WKWebView` parsing content the user explicitly opened.
- `folio-mcp` denies all reads, searches, listings, and exports when `FOLIO_MCP_SCOPE_PATHS` is unset, empty, or contains only invalid entries. `export_zip` requires an explicit `FOLIO_MCP_EXPORT_DIR`, rejects path traversal and symlink escapes, and never overwrites an existing file or symlink.
- `open_document` still accepts a filesystem path from the frontend IPC bridge (necessary for `NSOpenPanel` results); tightening this with an explicit backend-owned dialog flow is recommended post-v0.1.
- `calamine` loads one full worksheet into memory at a time when reading `.xlsx`/`.xls`/`.xlsm`/`.ods`. Very wide or style-dense sheets under 250 MiB can still spike RAM.
- `pdfjs-dist` memory usage depends on Chromium/WebKit JS heap limits for complex vector PDFs; Rust-side `MAX_PDF_BYTES` caps file size, not decoded canvas memory.
- Security tests in Rust (`cargo test -p folio-core`) and sandboxed `.app` verification have **not** been executed on this machine yet because `rustc`/`cargo` are not installed.
