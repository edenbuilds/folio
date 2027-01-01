#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

# Development-only local signing script. Do NOT publish locally built DMGs;
# use .github/workflows/release.yml for distributed releases and
# scripts/verify-release-local.sh to verify built DMGs locally.

export APPLE_SIGNING_IDENTITY="${APPLE_SIGNING_IDENTITY:-Developer ID Application: Omkar Sonawane (X62Q8VT4D3)}"
NOTARY_PROFILE="${NOTARY_PROFILE:-folio}"
# Use the installed identity and notarytool profile only. Do not let the
# bundler import certificates or submit the app separately.
unset APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD APPLE_ID APPLE_PASSWORD APPLE_API_KEY APPLE_API_KEY_PATH APPLE_API_ISSUER

if ! command -v cargo >/dev/null && command -v rustup >/dev/null; then
  export PATH="$(dirname "$(rustup which cargo)"):$PATH"
fi
target_dir="$(cargo metadata --locked --format-version 1 --no-deps |
  node -p 'JSON.parse(require("fs").readFileSync(0)).target_directory')"
arch="$(uname -m)"
sidecar_flag="--host-only"
case "${1:-}" in
  "") set -- ;;
  --universal)
    arch=universal
    sidecar_flag="--universal"
    set -- --target universal-apple-darwin
    target_dir="$target_dir/universal-apple-darwin" ;;
  *) echo "Usage: $0 [--universal]" >&2; exit 2 ;;
esac

# Build the bundled folio-mcp sidecar before Tauri packages the app.
./scripts/build-mcp-sidecar.sh "$sidecar_flag"

# The CLI temporarily promotes the OSS-only private API to a direct Cargo
# feature. Restore only that exact rewrite, including on a failed build.
stage="$(mktemp -d)"
manifest=src-tauri/Cargo.toml
cp "$manifest" "$stage/original.toml"
sed '/^tauri = /s/features = \[\]/features = ["macos-private-api"]/' "$manifest" > "$stage/oss.toml"
cleanup() {
  if cmp -s "$manifest" "$stage/oss.toml" && ! cmp -s "$manifest" "$stage/original.toml"; then
    cp "$stage/original.toml" "$manifest"
  fi
  rm -rf "$stage"
}
trap cleanup EXIT

# Tauri packages the sidecar at Folio.app/Contents/MacOS/folio-mcp.
# Sign the helper first with Developer ID + hardened runtime + timestamp
# (NO App Sandbox entitlement so MCP clients can launch it over stdio),
# then sign the outer app bundle with Entitlements.direct.plist.
npm run tauri build -- "$@" --bundles app --config src-tauri/tauri.oss.conf.json \
  -- --locked --no-default-features --features oss

bundle="$target_dir/release/bundle"
app="$bundle/macos/Folio.app"
mcp_bin="$app/Contents/MacOS/folio-mcp"
main_bin="$app/Contents/MacOS/folio"

test -x "$mcp_bin" || { echo "Missing bundled sidecar: $mcp_bin" >&2; exit 1; }
codesign --force --options runtime --timestamp \
  --sign "$APPLE_SIGNING_IDENTITY" \
  "$mcp_bin"
codesign --force --options runtime --timestamp \
  --entitlements src-tauri/Entitlements.direct.plist \
  --sign "$APPLE_SIGNING_IDENTITY" \
  "$app"

# Verify both binaries (lipo archs, signature, runtime, timestamp, no sandbox on helper).
for bin in "$mcp_bin" "$main_bin"; do
  echo "Verifying $bin (archs: $(lipo -archs "$bin"))"
  codesign --verify --strict --verbose=2 "$bin"
  bin_sig="$(codesign -dvv "$bin" 2>&1)"
  grep -Fx "Authority=$APPLE_SIGNING_IDENTITY" <<<"$bin_sig"
  grep -E 'flags=.*runtime' <<<"$bin_sig"
  grep '^Timestamp=' <<<"$bin_sig"
done
if codesign -d --entitlements - --xml "$mcp_bin" 2>/dev/null | grep -q "com.apple.security.app-sandbox"; then
  echo "Error: direct OSS folio-mcp helper must not carry app-sandbox entitlement" >&2
  exit 1
fi
codesign --verify --deep --strict --verbose=2 "$app"
if [ "$arch" = "universal" ]; then
  for bin in "$mcp_bin" "$main_bin"; do
    bin_archs="$(lipo -archs "$bin")"
    [[ "$bin_archs" == *"arm64"* && "$bin_archs" == *"x86_64"* ]] || {
      echo "Expected universal binary for $bin, got: $bin_archs" >&2
      exit 1
    }
  done
fi

version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")"
dmg="$bundle/dmg/Folio-${version}-${arch}.dmg"
mkdir -p "$bundle/dmg"
mkdir "$stage/image"
ditto "$app" "$stage/image/Folio.app"
ln -s /Applications "$stage/image/Applications"
hdiutil create -volname Folio -srcfolder "$stage/image" -format ULFO -ov "$dmg"
codesign --timestamp --sign "$APPLE_SIGNING_IDENTITY" "$dmg"
codesign --verify --strict --verbose=2 "$dmg"
printf 'Signed app: %s\nSigned DMG: %s\n' "$app" "$dmg"

if ! xcrun notarytool history --keychain-profile "$NOTARY_PROFILE" >/dev/null; then
  echo "Notary profile unavailable. Signed artifacts are ready to notarize later."
  printf 'xcrun notarytool submit %q --keychain-profile %q --wait\n' "$dmg" "$NOTARY_PROFILE"
  printf 'After acceptance, run\nxcrun stapler staple %q\nxcrun stapler validate %q\n' "$dmg" "$dmg"
  exit 0
fi

xcrun notarytool submit "$dmg" --keychain-profile "$NOTARY_PROFILE" --wait --output-format json > "$stage/result.json"
cat "$stage/result.json"
[[ "$(plutil -extract status raw "$stage/result.json")" == Accepted ]] || exit 1
xcrun stapler staple "$dmg"
xcrun stapler validate "$dmg"
echo "Notarized and stapled: $dmg"
