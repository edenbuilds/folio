#!/usr/bin/env bash
set -euo pipefail

DRY_RUN=false
DMG_PATH=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=true; shift ;;
    --dmg) DMG_PATH="$2"; shift 2 ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

PASS=0
WARN=0
FAIL=0

ok()   { echo "[PASS] $1"; PASS=$((PASS + 1)); }
warn() { echo "[WARN] $1"; WARN=$((WARN + 1)); }
fail() { echo "[FAIL] $1"; FAIL=$((FAIL + 1)); }

echo "=== Folio Release Preflight (dry_run=$DRY_RUN) ==="

# 1. Version consistency
PKG_VER="$(node -p "require('./package.json').version")"
TAURI_VER="$(node -p "require('./src-tauri/tauri.conf.json').version")"
CARGO_VER="$(awk -F'"' '/^version =/{print $2; exit}' Cargo.toml)"
if [ "$PKG_VER" = "$TAURI_VER" ] && [ "$PKG_VER" = "$CARGO_VER" ]; then
  ok "Version consistent across package.json, tauri.conf.json, Cargo.toml: $PKG_VER"
else
  fail "Version mismatch: package=$PKG_VER tauri=$TAURI_VER cargo=$CARGO_VER"
fi

# 2. License, security, and trust files
for f in LICENSE LICENSE-MIT LICENSE-APACHE SECURITY.md CONTRIBUTING.md THIRD-PARTY-NOTICES.md; do
  [ -s "$f" ] && ok "Present: $f" || fail "Missing: $f"
done

PKG_LIC="$(node -p "require('./package.json').license || ''")"
[ "$PKG_LIC" = "MIT OR Apache-2.0" ] && ok "package.json SPDX license: $PKG_LIC" || fail "Unexpected package.json license: $PKG_LIC"

# 3. Git state & remote
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  ok "Git repository initialized"
  git remote get-url origin >/dev/null 2>&1 && ok "Git origin remote configured" || warn "No git origin remote configured"
else
  warn "Not a git repository yet"
fi

# 4. Lockfiles
[ -f package-lock.json ] && ok "package-lock.json present" || fail "package-lock.json missing"
[ -f Cargo.lock ] && ok "Cargo.lock present" || warn "Cargo.lock missing (run cargo check once Rust is installed)"

# 5. Plist & JSON validity
for p in src-tauri/Info.plist src-tauri/Entitlements.plist src-tauri/Entitlements.direct.plist; do
  plutil -lint "$p" >/dev/null 2>&1 && ok "Valid plist: $p" || fail "Invalid plist: $p"
done

if grep -q "YOUR_TEAM_ID" src-tauri/Entitlements.plist; then
  warn "src-tauri/Entitlements.plist still contains YOUR_TEAM_ID placeholder"
fi

# Apple App Sandbox requires com.apple.security.network.client for WKWebView's WebContent/Networking XPC helpers.
for p in src-tauri/Entitlements.plist src-tauri/Entitlements.direct.plist; do
  if grep -q "com.apple.security.network.client" "$p"; then
    ok "WKWebView sandbox entitlement present in $p (required by Apple even for offline apps)"
  else
    fail "Missing com.apple.security.network.client in $p (WKWebView WebContent XPC crashes under App Sandbox without it)"
  fi
done
for s in "Install Folio.command" "scripts/test-sandbox-local.sh"; do
  if [ -f "$s" ]; then
    if grep -q "com.apple.security.network.client" "$s"; then
      ok "WKWebView sandbox entitlement present in $s"
    else
      fail "Missing com.apple.security.network.client in $s"
    fi
  fi
done

# 6. Icons
for icon in 32x32.png 128x128.png 128x128@2x.png icon.icns; do
  [ -f "src-tauri/icons/$icon" ] && ok "Icon present: src-tauri/icons/$icon" || warn "Icon missing: src-tauri/icons/$icon"
done

# 7. Bundle identifier & MAS private API guard
BUNDLE_ID="$(node -p "require('./src-tauri/tauri.conf.json').identifier")"
MAS_PRIVATE="$(node -p "require('./src-tauri/tauri.mas.conf.json').app?.macOSPrivateApi === false")"
[ "$MAS_PRIVATE" = "true" ] && ok "MAS config enforces macOSPrivateApi=false (identifier=$BUNDLE_ID)" || fail "MAS config must explicitly set macOSPrivateApi=false"

# 8. Frontend build & typecheck
if npm run build >/tmp/folio-preflight-ui.log 2>&1; then
  ok "Frontend typecheck + vite build passed"
else
  fail "Frontend build failed (see /tmp/folio-preflight-ui.log)"
fi

# 9. Rust checks (if toolchain installed)
if command -v cargo >/dev/null 2>&1; then
  cargo test --locked -p folio-core >/dev/null 2>&1 && ok "cargo test -p folio-core passed" || fail "cargo test -p folio-core failed"
  DIRECT="$(cargo tree --locked -p folio --no-default-features --features mas --depth 1 2>/dev/null || true)"
  FULL="$(cargo tree --locked -p folio --no-default-features --features mas -e features 2>/dev/null || true)"
  if grep -Eq "tauri-plugin-updater|window-vibrancy|reqwest|security-framework" <<<"$DIRECT" || grep -Eq "tauri-plugin-updater|macos-private-api" <<<"$FULL"; then
    fail "MAS feature graph contains forbidden crate/feature"
  else
    ok "MAS feature graph isolated (no updater, optional vibrancy, or macos-private-api)"
  fi
else
  warn "cargo not installed; skipped Rust tests, clippy, and feature-graph verification"
fi

# 10. Signing identities & DMG verification
ID_COUNT="$(security find-identity -v -p codesigning 2>/dev/null | grep -c "valid identities found" || true)"
if security find-identity -v -p codesigning 2>/dev/null | grep -q "Developer ID Application"; then
  ok "Developer ID Application signing identity available"
else
  warn "No Developer ID Application certificate found in Keychain"
fi

if [ -n "$DMG_PATH" ] && [ -f "$DMG_PATH" ]; then
  shasum -a 256 "$DMG_PATH"
  codesign --verify --strict --verbose=2 "$DMG_PATH" >/dev/null 2>&1 && ok "DMG signature verified" || fail "DMG signature invalid"
  spctl --assess --type open --context context:primary-signature "$DMG_PATH" >/dev/null 2>&1 && ok "Gatekeeper accepted DMG" || warn "Gatekeeper did not accept DMG"
elif [ -n "$DMG_PATH" ]; then
  fail "DMG not found: $DMG_PATH"
else
  warn "No --dmg supplied; skipped DMG signature, Gatekeeper, and checksum checks"
fi

# 11. Distribution JSON validity
if [ -f distribution/open-source-mac-os-apps/entry.json ]; then
  jq empty distribution/open-source-mac-os-apps/entry.json >/dev/null 2>&1 && ok "entry.json valid" || fail "entry.json invalid"
fi
if [ -f distribution/github/repository-metadata.json ]; then
  jq empty distribution/github/repository-metadata.json >/dev/null 2>&1 && ok "repository-metadata.json valid" || fail "repository-metadata.json invalid"
fi

# 12. Shell script syntax
for s in scripts/*.sh scripts/benchmarks/*.sh; do
  [ -f "$s" ] || continue
  bash -n "$s" >/dev/null 2>&1 && ok "Valid shell syntax: $s" || fail "Shell syntax error: $s"
done

echo "=== Summary: PASS=$PASS WARN=$WARN FAIL=$FAIL ==="
[ "$FAIL" -eq 0 ]
