# Security Policy

## Supported Versions

Security fixes target `main` and the latest `0.3.x` release.

| Version | Supported |
| --- | --- |
| `0.3.3` | Supported (current) |
| `0.3.0 - 0.3.2` | Upgrade to `0.3.3` |
| `< 0.3.0` | Unsupported |

## Reporting a Vulnerability

Do not open public GitHub issues for security vulnerabilities.

- **GitHub Private Vulnerability Reporting:** https://github.com/edenbuilds/folio/security/advisories/new
- **Email contact:** `omkar@affiniti.tech`

Include reproduction steps, file type, a synthetic proof-of-concept file (no personal data), the affected build (`oss` or `mas`), and your macOS version.

## Threat Model: Processing Untrusted Local Files

Folio opens arbitrary local files chosen by the user or handed off by Finder. Parsing complex binary and XML formats carries real risk; treat untrusted documents carefully.

### Implemented Protections

- **Opaque session IDs:** `open_document` validates and canonicalizes a regular file (`validate_input_file` in `crates/folio-core/src/security.rs`) and issues a random UUID `doc_id`. Subsequent `read_sheet_page`, `get_metadata`, `close_document`, and `docstream://` requests accept only registered `doc_id` tokens.
- **Archive traversal protection:** `safe_zip_entry_path` rejects Unix symlinks, backslashes, null bytes, and parent/root/prefix components using `zip::read::ZipFile::enclosed_name`.
- **ZIP decompression budgets:** Bounded `take()` reads enforce `MAX_ZIP_ENTRY_BYTES` (32 MiB), `MAX_ZIP_TOTAL_BYTES` (160 MiB), `MAX_ZIP_ENTRIES` (4,096), `MAX_ARCHIVE_FILE_BYTES` (250 MiB), and `MAX_EMBEDDED_IMAGE_BYTES` (8 MiB). Header-claimed sizes are never trusted alone.
- **DOCX external relationships:** Only archive-local PNG, JPEG, GIF, and WebP images referenced inside `word/_rels/document.xml.rels` (without `..` or leading `/`) are embedded. SVG, WMF, EMF, and remote URLs are ignored.
- **Spreadsheet memory limits:** `MAX_SHEET_ROWS` (1,000,000), `MAX_PAGE_SIZE` (500), and `MAX_ARCHIVE_FILE_BYTES` (250 MiB). CSV/TSV files use a sparse byte-offset index (every 1,000 rows). VBA macros are never executed.
- **Markdown and MDX handling:** `comrak` runs with `render.r#unsafe = false`, escaping raw HTML and unsafe URL schemes. MDX is parsed as inert Markdown/GFM text; JSX components are never executed.
- **Frontend sanitization and CSP:** `src/lib/sanitize.ts` runs DOMPurify with strict tag/attribute allowlists (`script`, `style`, `iframe`, `object`, `embed`, `svg`, `math` forbidden; links limited to `#`, `http:`, `https:`, `mailto:`; images limited to allowlisted raster `data:` URIs and `docstream://`). `src-tauri/tauri.conf.json` enforces `object-src 'none'`, `base-uri 'none'`, and `frame-src 'none'`.
- **PDF bounds:** `MAX_PDF_BYTES` (1 GiB). PDF bytes are served via `docstream://` in bounded HTTP `Range` chunks into a self-hosted `pdfjs-dist` worker. Remote font, CMap, and script fetches are blocked by CSP.
- **Deny-by-default MCP server:** `folio-mcp` and its `--json` CLI deny all document reads, searches, listings, resources, prompts, and exports when `FOLIO_MCP_SCOPE_PATHS` is unset, empty, or contains only invalid entries.
- **Scoped, no-clobber ZIP export:** `export_zip` requires an explicit `FOLIO_MCP_EXPORT_DIR`, validates canonicalized parent directories against traversal and symlink escapes, fails if any input disappears, and publishes archives atomically without overwriting existing files or symlinks.
- **Signed auto-updates (OSS only):** Updates are fetched over HTTPS from GitHub Releases and verified against an embedded minisign public key before installation. Downgrades, missing metadata, and invalid signatures are rejected.
- **Bundled sample isolation:** Samples opened from Home or `Cmd+K` are copied no-clobber into the user's app data directory before opening so the signed app bundle is never modified.

### Distribution Differences (Direct OSS vs. Mac App Store)

| Aspect | Direct OSS (`--features oss`) | Mac App Store (`--features mas`) |
| --- | --- | --- |
| App Sandbox | Disabled (`Entitlements.direct.plist`, Hardened Runtime enabled) | Enabled (`Entitlements.plist`) |
| Bundled `folio-mcp` helper | Signed with Developer ID + Hardened Runtime + timestamp (no App Sandbox so MCP clients can launch it over stdio) | Bundled and signed inside the sandboxed app package |
| MCP access control | Deny-by-default: requires explicit `FOLIO_MCP_SCOPE_PATHS`; `export_zip` requires `FOLIO_MCP_EXPORT_DIR` and atomic no-clobber writes | Same core deny-by-default `folio-mcp` rules |
| Auto-updater | `tauri-plugin-updater` with minisign signature verification | **Stripped at compile time** |
| Native vibrancy / private API | Optional (`window-vibrancy`, `macOSPrivateApi: true`) | **Stripped at compile time** (`macOSPrivateApi: false`) |
| Signing & trust | Developer ID + Hardened Runtime + Notarization | Apple Distribution + Provisioning Profile + App Review |

### Known Limitations

- The direct OSS build drops App Sandbox (while keeping Hardened Runtime enabled) so **Connect to AI** can update real client config files such as `~/Library/Application Support/Claude/claude_desktop_config.json`. Existing data from older sandbox containers (`~/Library/Containers/app.folioviewer.mac/Data`) is migrated once, non-destructively, leaving the old container intact.
- App Sandbox in the MAS build limits filesystem access to user-selected files, but it does not protect against bugs inside parsers or `WKWebView` handling content the user explicitly opened.
- `calamine` loads one full worksheet into memory at a time when reading `.xlsx`/`.xls`/`.xlsm`/`.ods`. Very wide or style-dense sheets under 250 MiB can still spike RAM.
- `pdfjs-dist` memory usage depends on WebKit JS heap limits for complex vector PDFs; Rust-side `MAX_PDF_BYTES` caps file size, not decoded canvas memory.
