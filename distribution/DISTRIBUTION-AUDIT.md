# Distribution Audit: Folio

Audit date: 2026-12-31
Audited workspace: `/Users/apple/.t3/scratch/2026-12-31-you-are-a-senior-rust-13c23f97`

## Verified Facts

| Item | Value / Status | Evidence |
| --- | --- | --- |
| Canonical GitHub repository | **NOT CONFIGURED** | Workspace is not a git repository (`fatal: not a git repository`) |
| Repository visibility | **UNKNOWN** | No remote repository exists yet |
| GitHub owner (authenticated CLI) | `edenbuilds` (CLI logged in, NOT bound to repo) | `gh auth status` returned `edenbuilds` (`repo`, `workflow`, `read:org`, `gist` scopes) |
| Default branch | **NOT CONFIGURED** | No git repo initialized |
| Application name | `Folio` | `src-tauri/tauri.conf.json` (`productName`) |
| Bundle identifier | `app.folioviewer.mac` | `src-tauri/tauri.conf.json` (`identifier`) |
| Semantic version | `0.1.0` | Consistent in `Cargo.toml`, `package.json`, `src-tauri/tauri.conf.json` |
| Minimum supported macOS | `13.0` | `src-tauri/tauri.conf.json` (`minimumSystemVersion`) |
| Architectures targeted | `aarch64-apple-darwin` + `x86_64-apple-darwin` (Universal) | `rust-toolchain.toml`, `scripts/sign-and-package-mas.sh` |
| Local host hardware | Apple M5 (`Mac17,2`), 24 GiB RAM, `arm64`, macOS `26.6.2` (`25G83`) | `sw_vers`, `sysctl` |
| Rust toolchain installed | **MISSING** (`rustc`, `cargo`, `rustup` not installed) | `command -v rustc cargo rustup` |
| `Cargo.lock` committed | **MISSING** | No `Cargo.lock` exists yet |
| `package-lock.json` committed | **PRESENT** | Verified in workspace (`npm install` succeeded) |
| Developer ID signing status | **BLOCKED** (0 valid codesigning identities in Keychain) | `security find-identity -v -p codesigning` |
| Apple notarization status | **BLOCKED** (`notarytool` not found on PATH; no API key configured) | `command -v notarytool` |
| Gatekeeper acceptance | **BLOCKED** (no built/signed `.app` or `.dmg` exists) | No release artifact present |
| App Sandbox status | Configured in plist, **untested at runtime** | `src-tauri/Entitlements.plist` and `Entitlements.direct.plist` pass `plutil -lint` |
| Universal DMG availability | **NOT BUILT** | No `dist-release/*.dmg` exists |
| Public release download URLs | **NONE** | No GitHub repo or published release |
| SHA-256 checksums | **NONE** | Calculated only after signing and stapling real DMG |
| License eligibility | `MIT OR Apache-2.0` (OSI-approved dual license) | `LICENSE`, `LICENSE-MIT`, `LICENSE-APACHE`, `Cargo.toml`, `package.json` |
| Copyright holder | `Omkar Sonawane` | Verified from `git config --global user.name` |
| Third-party license audit | JS audited; **Rust transitive audit pending `Cargo.lock`** | `THIRD-PARTY-NOTICES.md` |
| Public icon & screenshots | **MISSING** (`src-tauri/icons/` does not exist yet) | Workspace directory inspection |
| App Store listing | **NOT PUBLISHED** | No App Store URL or App Store ID |
| Repository age & notability | **0 days / 0 stars / 0 forks / 0 watchers** | No public GitHub repo exists yet |
| Private vulnerability reporting | **UNKNOWN** (cannot verify without remote repo) | `SECURITY.md` notes setup step |
| Homebrew `folio` token collision | **AVAILABLE** (no cask `Casks/f/folio.rb`, no formula `Formula/f/folio.rb`) | HTTP 404 on both `Homebrew/homebrew-cask` and `Homebrew/homebrew-core` |
| Existing GitHub tap collision | Note: `kaushal07wick/homebrew-folio` exists (unrelated repo) | GitHub repository search |
| `open-source-mac-os-apps` duplicates | **NONE** (0 existing entries, 0 issues, 0 PRs) | Checked `applications.json` (1,517 entries) and `gh search` |
| `jeffreyjackson/mac-apps` duplicates | **NONE** (0 existing entries, 0 issues, 0 PRs) | Checked `README.md` (`### Productivity`) and `gh search`; note similar app `Glim` is listed |

## Channel Readiness Matrix

| Channel | Readiness | Exact Evidence | Smallest Corrective Action |
| --- | --- | --- | --- |
| First-party Homebrew tap (`<owner>/homebrew-tap`) | **BLOCKED** | Template ready locally; missing remote repo, signed universal DMG, SHA-256, and icons | Initialize git repo, install Rust, build/sign/notarize DMG, materialize `Casks/folio.rb`, push tap repo |
| Official `Homebrew/homebrew-cask` | **NOT ELIGIBLE YET** | Repo does not exist (0 days old vs >30 days; 0 stars vs 225 stars / 90 forks / 90 watchers self-submission threshold) | Use first-party tap first; wait until repo >30 days old and meets Homebrew Package Acceptance Policy notability metrics |
| `serhii-londar/open-source-mac-os-apps` | **BLOCKED** | Patch generated against live `master`, but missing public repo URL, icon URL, and synthetic screenshots | Create public repo, commit real icon + synthetic screenshots, fill `entry.json`, regenerate `READY.patch`, open PR |
| `jeffreyjackson/mac-apps` | **BLOCKED** | Patch generated against live `master`, but requires public repo URL (checked by CI link checker) | Push public repo with `LICENSE` and README build steps, substitute `<GITHUB_OWNER>`, regenerate `READY.patch`, open PR |
| Direct GitHub Release (universal DMG) | **BLOCKED** | Workflow ready (`.github/workflows/release.yml`), but missing Rust lockfile, icons, Developer ID cert, and notary key | Install Rust, commit `Cargo.lock`, add icons, configure `oss-release`/`oss-publish` GitHub environments and secrets, push `v0.1.0` tag |
| Mac App Store (universal `.pkg`) | **PENDING EXTERNAL APPROVAL** | Workflow ready (`.github/workflows/mas-build.yml`), MAS feature split configured, no Apple Distribution / Installer certs or `embedded.provisionprofile` | Create App Store Connect app record, generate certs/profile, replace `YOUR_TEAM_ID`, configure `mas-build`/`mas-upload` secrets, submit for App Review |
| GitHub Topics & Metadata | **BLOCKED** | Metadata JSON and CLI script ready, no remote repo exists | Create GitHub repo and run `./distribution/github/apply-metadata.sh <owner>/folio` |
