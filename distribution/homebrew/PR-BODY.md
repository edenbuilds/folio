**Important:** *Do not submit this PR until Folio satisfies Homebrew's Package Acceptance Policy (repository older than 30 days and notability thresholds: 225 stars, 90 forks, or 90 watchers for self-submissions; 75 stars, 30 forks, or 30 watchers for third-party submissions).*

After making any changes to a cask, follow the checklist below.

- [ ] The submission is for [a stable version](https://docs.brew.sh/Acceptable-Casks#stable-versions) or [documented exception](https://docs.brew.sh/Acceptable-Casks#but-there-is-no-stable-version).
- [ ] `brew audit --cask --online folio` is error-free.
- [ ] `brew style --fix folio` reports no offenses.
- [ ] All commits follow the pattern `folio <version> (new cask)`.
- [ ] `sha256` matches the signed, notarized, stapled universal DMG (`Folio-0.1.0-universal.dmg`).
- [ ] Repository URL, age (>30 days), and notability threshold are verified.

## Summary

- Adds `folio`, a lightweight read-only macOS viewer for Markdown, CSV/TSV, Excel/ODS, Word (`.docx`), and PDF documents built with Rust and Tauri v2.
- Universal binary supporting Apple Silicon (`arm64`) and Intel (`x86_64`), minimum macOS 13.0 (Ventura).
- Signed with Developer ID, Hardened Runtime, notarized, and stapled.
- Source code dual-licensed under `MIT OR Apache-2.0`.
