# Validation: `jeffreyjackson/mac-apps`

Target repository: `https://github.com/jeffreyjackson/mac-apps` (default branch: `master`)
Target file: `README.md` -> section `### Productivity`

## Checks Performed
- Duplicate check: **0** existing Folio entries; **0** matching issues or PRs via `gh search`. (Note: `Glim` is listed nearby as another Rust file viewer.)
- Placement: case-insensitive alphabetical order between `EasySeal` and `Frit`.
- Format check: `- [Folio](https://github.com/<GITHUB_OWNER>/folio) - Read-only viewer for Markdown, spreadsheets, Word and PDF documents on macOS.`
- Description length: 74 characters (well under the ~120 character cap), single sentence, period at end, no superlatives.
- License check: `LICENSE`, `LICENSE-MIT`, `LICENSE-APACHE` present in repo root (`MIT OR Apache-2.0`, OSI-approved).
- Patch generated directly against live `master` `README.md`.

## Remaining Blockers Before Opening PR
- Public repository does not exist yet; upstream CI link checker will fail until `<GITHUB_OWNER>/folio` is live and public.
