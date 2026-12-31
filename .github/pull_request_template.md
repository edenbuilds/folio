## Summary

<!-- What changed and why? -->

## Verification

- [ ] `npm run typecheck && npm run build`
- [ ] `cargo test -p folio-core`
- [ ] `cargo clippy -p folio-core --all-targets -- -D warnings`
- [ ] `cargo check -p folio --no-default-features --features mas`
- [ ] `cargo check -p folio --no-default-features --features oss`
- [ ] Sandboxed `.app` smoke test (`./scripts/test-sandbox-local.sh`) if touching I/O, CSP, or entitlements

## Security & Licensing

- [ ] No secrets, certificates, or provisioning profiles included
- [ ] No private APIs introduced into the `mas` feature path
- [ ] Any new fixture files are synthetic and contain no personal data
