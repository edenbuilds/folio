#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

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
case "${1:-}" in
  "") set -- ;;
  --universal)
    arch=universal
    set -- --target universal-apple-darwin
    target_dir="$target_dir/universal-apple-darwin" ;;
  *) echo "Usage: $0 [--universal]" >&2; exit 2 ;;
esac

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

# Tauri signs nested code before the outer bundle with hardenedRuntime and
# Entitlements.direct.plist. Package that exact bundle without modifying it.
npm run tauri build -- "$@" --bundles app --config src-tauri/tauri.oss.conf.json \
  -- --locked --no-default-features --features oss

bundle="$target_dir/release/bundle"
app="$bundle/macos/Folio.app"
codesign --verify --deep --strict --verbose=2 "$app"
signature="$(codesign -dvv "$app" 2>&1)"
grep -Fx "Authority=$APPLE_SIGNING_IDENTITY" <<<"$signature"
grep -E 'flags=.*runtime' <<<"$signature"
grep '^Timestamp=' <<<"$signature"

version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")"
dmg="$bundle/dmg/Folio-${version}-${arch}.dmg"
mkdir -p "$bundle/dmg"
mkdir "$stage/image"
ditto "$app" "$stage/image/Folio.app"
ln -s /Applications "$stage/image/Applications"
hdiutil create -volname Folio -srcfolder "$stage/image" -format UDZO -ov "$dmg"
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
