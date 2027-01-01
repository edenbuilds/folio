# Folio MCP Plugins & Manifests

Folio supports lightweight, declarative local plugin manifests stored under:

```text
~/.config/folio/plugins/*.json
```

Plugin manifests describe reusable prompt workflows, tool presets, and file-type filters that accompany Folio's local `folio-mcp` server without executing arbitrary remote code.

## Manifest Schema

Each `.json` file in `~/.config/folio/plugins/` should follow this shape:

```json
{
  "schemaVersion": 1,
  "id": "quarterly-board-brief",
  "name": "Quarterly Board Brief",
  "version": "1.0.0",
  "description": "Summarize a folder or workspace group of PDFs and spreadsheets into a board memo.",
  "author": "Your Name",
  "fileKinds": ["pdf", "xlsx", "csv", "markdown"],
  "requiredTools": [
    "list_group_files",
    "inspect_pdf",
    "read_document",
    "search_documents"
  ],
  "prompts": [
    {
      "name": "board-brief",
      "description": "Generate a concise one-page executive brief with sourced numbers.",
      "arguments": [
        { "name": "paths", "description": "Comma-separated document paths", "required": true }
      ],
      "template": "Use Folio tools to inspect {{paths}} and write a one-page board brief with cited metrics and risks."
    }
  ]
}
```

## Fields

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `schemaVersion` | `number` | Yes | Must be `1`. |
| `id` | `string` | Yes | Lowercase kebab-case identifier, unique across installed plugins. |
| `name` | `string` | Yes | Human-readable display name. |
| `version` | `string` | Yes | Semantic version string (for example `1.0.0`). |
| `description` | `string` | Yes | One-sentence summary of what the plugin provides. |
| `author` | `string` | No | Author or team name. |
| `fileKinds` | `string[]` | No | Optional list of Folio `DocKind` values (`pdf`, `markdown`, `docx`, `csv`, `tsv`, `spreadsheet`, `pptx`, `json`, `image`, `zip`). |
| `requiredTools` | `string[]` | No | Folio MCP tool names used by the plugin's prompts. |
| `prompts` | `array` | No | Prompt definitions with `name`, `description`, `arguments`, and `template`. |

## Security Model

- Manifests are pure declarative JSON files. Folio never downloads or executes code from a plugin manifest.
- All file operations still run through `folio-core::security::validate_input_file` and obey `FOLIO_MCP_SCOPE_PATHS` when a session is scoped to specific files or workspace groups.
- Keep secrets out of plugin manifests. Use macOS Keychain for API credentials or optional client environment variables.

## Scoped Access

To restrict `folio-mcp` to specific documents (for example when using **Connect this file** or **Connect this group** in Folio), set:

```text
FOLIO_MCP_SCOPE_PATHS=/abs/path/a.pdf:/abs/path/b.xlsx
```

When set, `resources/list` only exposes the scoped documents and tool calls reject paths outside the allowlist.
