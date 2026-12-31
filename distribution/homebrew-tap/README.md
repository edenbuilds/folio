# homebrew-tap

First-party Homebrew tap for [Folio](https://github.com/<GITHUB_OWNER>/folio).

## Install

```bash
brew install --cask <GITHUB_OWNER>/tap/folio
```

## Upgrade / Uninstall

```bash
brew upgrade --cask folio
brew uninstall --cask folio
# Also remove app preferences, caches, and sandbox container data:
brew uninstall --cask --zap folio
```

> Note: Replace `<GITHUB_OWNER>` with the real GitHub owner name before pushing this repository to `https://github.com/<GITHUB_OWNER>/homebrew-tap`.
