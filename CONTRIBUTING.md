# Contributing to Folio

Thank you for helping improve Folio.

## License

By submitting a pull request, you agree that your contribution is dual-licensed under `MIT OR Apache-2.0`, matching the root `LICENSE` file.

## Local Setup

Requirements:
- macOS 13.0 or later (tested target baseline)
- Xcode Command Line Tools (`xcode-select --install`)
- Rust `1.92.0` (`rust-toolchain.toml`) with `aarch64-apple-darwin` and `x86_64-apple-darwin` targets
- Node.js LTS and npm

```bash
npm ci
npm run typecheck
npm run build
node --test tests/*.test.mjs
cargo test --workspace --locked
cargo clippy -p folio-core -p folio-mcp --all-targets --locked -- -D warnings
cargo check -p folio --no-default-features --features mas --locked
cargo check -p folio --no-default-features --features oss --locked
./scripts/verify-release-local.sh
```

## Development Rules

- Keep `crates/folio-core` free of Tauri dependencies so the parser core remains reusable.
- Never relax archive traversal, decompression cap, DOMPurify, or CSP guards without tests.
- Keep `mas` free of private Apple APIs, updater code, and unnecessary network entitlements.
- Verify file-opening changes against a sandboxed `.app` bundle via `./scripts/test-sandbox-local.sh` rather than relying solely on `tauri dev`.
- Include synthetic fixture files only in tests and bug reports. Never commit personal or confidential documents.
- Do not include credentials, signing identities, `.p12` files, or `.provisionprofile` files.

## Pull Request Checklist

- Clear summary of the change and rationale.
- Tests covering parser or security changes.
- Output of `npm run build` and `cargo test` / `cargo clippy` (state clearly if any check could not run).
- Feature isolation check for both `mas` and `oss` when touching `src-tauri/`.
