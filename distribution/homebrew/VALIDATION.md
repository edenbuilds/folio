# Homebrew Cask Validation Notes

Target repository: `https://github.com/Homebrew/homebrew-cask` (default branch: `main`)
Target path: `Casks/f/folio.rb`

## Token & Policy Audit (Verified 2026-12-31)
- `Casks/f/folio.rb`: **HTTP 404 (token `folio` available)**
- `Formula/f/folio.rb`: **HTTP 404 (no formula collision)**
- `Homebrew/brew/docs/Package-Acceptance-Policy.md`:
  - Standard threshold: >= 75 stars, 30 forks, or 30 watchers.
  - Self-submission threshold: >= 225 stars, 90 forks, or 90 watchers.
  - Age rule: repository older than 30 days.
  - Livecheck: must work without `skip`.

## Current Eligibility
**NOT ELIGIBLE YET.** Do not open a PR yet.
1. No public GitHub repository exists yet (0 days, 0 stars).
2. No signed, notarized, stapled universal DMG exists yet (`sha256` is `:no_check` template placeholder, which `brew audit --new` rejects).
3. `zap` paths are conservative standard macOS sandbox/container paths for `app.folioviewer.mac`, not yet observed after installing a real `Folio.app`. Inspect `~/Library` before and after launching a real build before finalizing `zap`.

## Commands to Run After Materializing Real Release Metadata
```bash
./distribution/homebrew/materialize-cask.sh <github-owner> 0.1.0 <verified-sha256>
brew style ./distribution/homebrew/folio.rb
brew audit --new --online ./distribution/homebrew/folio.rb
brew install --cask ./distribution/homebrew/folio.rb
open -a Folio
brew uninstall --cask --zap folio
```

## Validation Performed in This Session
- Checked token availability live against `Homebrew/homebrew-cask` and `Homebrew/homebrew-core`.
- Read live `Acceptable-Casks.md`, `Package-Acceptance-Policy.md`, and `.github/PULL_REQUEST_TEMPLATE.md`.
- Did **not** run `brew audit` / `brew install` because no signed DMG exists yet and `sha256` is intentionally a template placeholder.
