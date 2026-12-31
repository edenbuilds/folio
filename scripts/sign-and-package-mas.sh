#!/usr/bin/env bash
set -euo pipefail

APP_SIGN_ID="${APP_SIGN_ID:?Set APP_SIGN_ID to Apple Distribution identity}"
PKG_SIGN_ID="${PKG_SIGN_ID:?Set PKG_SIGN_ID to 3rd Party Mac Developer Installer identity}"
ASC_KEY_ID="${ASC_KEY_ID:?Set ASC_KEY_ID}"
ASC_ISSUER_ID="${ASC_ISSUER_ID:?Set ASC_ISSUER_ID}"

APP_BUNDLE="target/universal-apple-darwin/release/bundle/macos/Folio.app"
OUT_PKG="dist-release/Folio-mas.pkg"

mkdir -p dist-release

npm run tauri build -- \
  --target universal-apple-darwin \
  --bundles app \
  --config src-tauri/tauri.mas.conf.json \
  -- --no-default-features --features mas

lipo -info "$APP_BUNDLE/Contents/MacOS/folio"
test -f "$APP_BUNDLE/Contents/embedded.provisionprofile"

if [ -d "$APP_BUNDLE/Contents/Frameworks" ]; then
  find "$APP_BUNDLE/Contents/Frameworks" -type f \( -name "*.dylib" -o -perm +111 \) \
    -exec codesign --force --sign "$APP_SIGN_ID" --entitlements src-tauri/Entitlements.plist {} \;
fi

codesign --force --sign "$APP_SIGN_ID" \
  --entitlements src-tauri/Entitlements.plist \
  "$APP_BUNDLE"

codesign --verify --strict --verbose=4 "$APP_BUNDLE"
codesign -dv --entitlements :- "$APP_BUNDLE"

xcrun productbuild \
  --component "$APP_BUNDLE" /Applications \
  --sign "$PKG_SIGN_ID" \
  "$OUT_PKG"

xcrun altool --validate-package "$OUT_PKG" \
  --type macos \
  --apiKey "$ASC_KEY_ID" \
  --apiIssuer "$ASC_ISSUER_ID"

xcrun altool --upload-package "$OUT_PKG" \
  --type macos \
  --apiKey "$ASC_KEY_ID" \
  --apiIssuer "$ASC_ISSUER_ID"
