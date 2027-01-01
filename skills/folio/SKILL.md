---
name: folio
description: Read, search, inspect, summarize, annotate, convert, and export local documents (PDF, Markdown, DOCX, CSV, TSV, XLSX, PPTX, JSON, Images, ZIP) using Folio's local folio-mcp server and folio CLI.
---

# Folio Document Skill

Use Folio's local MCP server (`folio-mcp`) or the `folio` CLI whenever a user asks to read, search, inspect, summarize, extract structured data from, compare, or export local documents on macOS.

## Principles

1. **Local-first and private:** All parsing runs locally on the user's machine with zero cloud uploads.
2. **Deny-by-default scoped access:** `folio-mcp` and its `--json` CLI deny all document access unless `FOLIO_MCP_SCOPE_PATHS` (or `--scope <path[:path]>`) explicitly lists approved files. `export_zip` also requires an explicit `FOLIO_MCP_EXPORT_DIR` and never overwrites existing files.
3. **Prefer bounded reads:** Use `open_document` and `inspect_pdf` before requesting large sections or row pages.
4. **Never mutate originals silently:** Recommend saving exports to a new path or keeping Folio's backup copy.

## Available MCP Tools

- `open_document` (`path`): Open a document and inspect metadata, outline headings, sheet list, and size.
- `read_document` (`path`, optional `heading_id`, `max_chars`, `sheet_index`, `offset`, `limit`, `filter`): Read bounded text sections from Markdown/DOCX/JSON or row pages from CSV/TSV/XLSX/ODS.
- `search_documents` (`path`, `query`, optional `max_matches`): Search text across Markdown, DOCX, JSON, PPTX, CSV/TSV, spreadsheets, or ZIP entries.
- `inspect_pdf` (`path`): Extract PDF classification (text-based vs scanned), page count, encoding quality, and structured Markdown via `pdf-inspector`.
- `list_zip` (`path`): List entries inside a `.zip` archive with zip-slip safety checks.
- `export_document` (`path`, optional `format`, `theme_id`): Export Markdown or DOCX to sanitized styled HTML (themes: `warm-editorial`, `swiss-grid`, `paper-serif`, `graphite-dark`, `terminal-mono`, `newsletter-clean`) or plain text/JSON summary.
- `export_zip` (`paths`, `output_path`): Bundle one or more local files into a `.zip` archive.
- `list_annotations` (`path`): Read saved Folio sidecar annotations (`.folio-annotations.json`) if present.
- `list_group_files` (`paths`): Summarize metadata and readiness across a workspace group of files.

Legacy tool names (`folio_open_summary`, `folio_read_section`, `folio_query_sheet`, `folio_search_document`, `folio_export_styled_html`) remain supported as aliases.

## Preloaded MCP Prompts

- `summarize-doc`: Executive summary with key facts, headings, and citations.
- `extract-tables-json`: Extract tabular data into normalized JSON objects.
- `compare-docs`: Structured diff of claims, metrics, and structure across two documents.
- `fill-and-sign-pdf`: Checklist to inspect a PDF, review fields, and prepare for Folio E-Sign.
- `redact-pii`: Scan a document for emails, phones, SSNs, cards, and IPv4 addresses before sharing.
- `convert-format`: Plan and execute clean conversion between Markdown, HTML, CSV, JSON, YAML, or XLSX.
- `group-brief`: Produce a unified brief across all files in a Folio workspace group.

## CLI Shortcuts

```bash
folio open /path/to/file.pdf
folio mcp
folio inspect /path/to/file.pdf
folio search /path/to/file.md "architecture"
folio export /path/to/file.md html
folio convert /path/to/data.csv json
```

## Plugin Manifests

Users can declare optional local metadata/prompt plugins at `~/.config/folio/plugins/*.json`. See `docs/MCP_PLUGINS.md` for the JSON schema.
