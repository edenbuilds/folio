# Validation: `serhii-londar/open-source-mac-os-apps`

Target repository: `https://github.com/serhii-londar/open-source-mac-os-apps` (default branch: `master`)
Target file: `applications.json` (1,517 existing entries checked on 2026-12-31)

## Checks Performed
- Duplicate check: **0** existing entries named Folio; **0** matching issues or PRs found via `gh search`.
- Placement: alphabetical by `title` at index 403, between `Folderglass` and `Footbridge`.
- Categories verified against live `applications.json`: `editors/markdown`, `productivity`, `utilities`.
- Languages verified against live `applications.json`: `rust`, `typescript`.
- `short_description` ends with a period.
- `app_store_url` omitted because no App Store listing is published yet.
- Patch generated directly against live `master` `applications.json` and JSON syntax validated via `python3 -m json.tool`.

## Remaining Blockers Before Opening PR
- Public GitHub repository URL (`<GITHUB_OWNER>/folio`) does not exist yet.
- `src-tauri/icons/128x128@2x.png` does not exist yet.
- Synthetic screenshots (`docs/screenshots/markdown.png`, `docs/screenshots/spreadsheet.png`) do not exist yet.
