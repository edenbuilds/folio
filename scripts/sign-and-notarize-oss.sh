#!/usr/bin/env bash
set -euo pipefail

NOTARY_PROFILE="${NOTARY_PROFILE:-FOLIO_NOTARY}"

npm run tauri build -- \
  --target universal-apple-darwin \
  --bundles app,dmg \
  --config src-tauri/tauri.oss.conf.json \
  -- --no-default-features --features oss

DMG="$(ls target/universal-apple-darwin/release/bundle/dmg/*.dmg | head -n 1)"

xcrun notarytool submit "$DMG" --keychain-profile "$NOTARY_PROFILE" --wait
xcrun stapler staple "$DMG"
echo "Notarized and stapled: $DMG"
