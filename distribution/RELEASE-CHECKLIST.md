# Folio Release Checklist

Ordered execution path from local scaffold to public OSS release, Homebrew tap, directory submissions, official cask, and Mac App Store submission.

## 1. Prepare the Release
- [ ] Install Rust (`brew install rustup && rustup-init -y && rustup target add aarch64-apple-darwin x86_64-apple-darwin`).
- [ ] Generate and commit `Cargo.lock` (`cargo check -p folio --no-default-features --features oss`).
- [ ] Add verified app icons in `src-tauri/icons/` (`32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.icns`).
- [ ] Complete `THIRD-PARTY-NOTICES.md` with full transitive Cargo license output (`cargo metadata` or `cargo about`).
- [ ] Capture synthetic screenshots (no personal data) for Markdown, spreadsheet, DOCX, and PDF views.
- [ ] Initialize git repository and push to public GitHub remote (`https://github.com/<owner>/folio`).
- [ ] Enable GitHub Private Vulnerability Reporting in **Settings -> Code security**.
- [ ] Verify version parity in `Cargo.toml`, `package.json`, and `src-tauri/tauri.conf.json`.

## 2. Run Local Preflight
- [ ] `./scripts/release-preflight.sh --dry-run`
- [ ] `cargo test --locked -p folio-core`
- [ ] `cargo clippy --locked -p folio-core --all-targets -- -D warnings`
- [ ] `./scripts/test-sandbox-local.sh` (test cold-start and runtime Finder double-click, Unicode/space paths, `Cmd+O`, Console.app sandbox logs).
- [ ] Run `./scripts/benchmarks/run-benchmarks.sh` on installed apps and update `BENCHMARKS.md` using `render-table.py`.

## 3. Create Protected GitHub Environments & Secrets
- [ ] Create `oss-release` environment with secrets: `APPLE_CERTIFICATE_P12_BASE64`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_NOTARY_KEY_P8_BASE64`, `APPLE_NOTARY_KEY_ID`, `APPLE_NOTARY_ISSUER_ID`.
- [ ] Create `oss-publish` environment with required reviewer approval.
- [ ] Create `mas-build` and `mas-upload` environments (isolated) with: `MAS_APP_CERT_P12_BASE64`, `MAS_APP_CERT_PASSWORD`, `MAS_APP_SIGN_IDENTITY`, `MAS_INSTALLER_CERT_P12_BASE64`, `MAS_INSTALLER_CERT_PASSWORD`, `MAS_INSTALLER_SIGN_IDENTITY`, `MAS_PROVISIONPROFILE_BASE64`, `MAS_ASC_KEY_P8_BASE64`, `MAS_ASC_KEY_ID`, `MAS_ASC_ISSUER_ID`.

## 4. Build the Signed Universal DMG (OSS)
- [ ] Tag and push: `git tag v0.1.0 && git push origin v0.1.0` (triggers `.github/workflows/release.yml`).
- [ ] Confirm workflow passes universal Mach-O check, codesign verify, notarization, stapling, Gatekeeper `spctl`, checksums, SBOM, and attestation.

## 5. Verify Checksums & Draft Release
- [ ] Download `Folio-0.1.0-universal.dmg` and `SHA256SUMS` from the draft release.
- [ ] Verify locally: `shasum -a 256 -c SHA256SUMS` and `spctl --assess --type open --context context:primary-signature --verbose Folio-0.1.0-universal.dmg`.

## 6. Publish the Approved GitHub Release
- [ ] Approve `oss-publish` environment and change draft release to Published once verified.
- [ ] Apply GitHub metadata and topics: `./distribution/github/apply-metadata.sh <owner>/folio`.

## 7. Publish / Update the First-Party Homebrew Tap
- [ ] Run `./distribution/homebrew/materialize-cask.sh <owner> 0.1.0 <sha256>`.
- [ ] Copy `distribution/homebrew-tap/` to `<owner>/homebrew-tap` repo and push (after explicit owner authorization).
- [ ] Verify: `brew install --cask <owner>/tap/folio`.

## 8. Submit Eligible Directory PRs
- [ ] Update `distribution/open-source-mac-os-apps/entry.json` with live HTTPS icon and screenshot URLs, regenerate `READY.patch`, validate JSON, submit PR to `serhii-londar/open-source-mac-os-apps`.
- [ ] Replace `<GITHUB_OWNER>` in `distribution/mac-apps/README-entry.md`, regenerate `READY.patch`, submit PR to `jeffreyjackson/mac-apps`.

## 9. Submit Official Homebrew Cask (Only Once Eligible)
- [ ] Confirm repo age >= 30 days and notability meets Homebrew Package Acceptance Policy (self-submission: 225 stars, 90 forks, or 90 watchers; third-party: 75 stars, 30 forks, or 30 watchers).
- [ ] Run `brew audit --new --cask ./distribution/homebrew/folio.rb` and `brew style ./distribution/homebrew/folio.rb`.
- [ ] Submit PR targeting `Homebrew/homebrew-cask` `main` branch (`Casks/f/folio.rb`).

## 10. Build and Submit Mac App Store `.pkg`
- [ ] Replace `YOUR_TEAM_ID` in `src-tauri/Entitlements.plist`.
- [ ] Run `.github/workflows/mas-build.yml` manually on `main` (first with `upload_to_app_store: false`, verify clean feature graph and `altool --validate-package`).
- [ ] Re-run with `upload_to_app_store: true` and approve `mas-upload`.
- [ ] After App Review approval, swap README header to `distribution/readme/header-post-app-store.md` and add verified `app_store_url` to `open-source-mac-os-apps`.
