#!/usr/bin/env bash
set -euo pipefail

npm run tauri build -- --bundles app -- --no-default-features --features mas

APP="target/release/bundle/macos/Folio.app"
PLIST="$(mktemp -t folio-local-sandbox.XXXXXX.plist)"
trap 'rm -f "$PLIST"' EXIT

cat > "$PLIST" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>com.apple.security.app-sandbox</key><true/>
  <key>com.apple.security.files.user-selected.read-only</key><true/>
  <key>com.apple.security.files.bookmarks.app-scope</key><true/>
  <!-- Required by WKWebView under App Sandbox so WebContent/Networking XPC helpers can spawn; Folio stays offline. -->
  <key>com.apple.security.network.client</key><true/>
</dict></plist>
EOF

codesign --force --sign - --entitlements "$PLIST" "$APP"
codesign -dv --entitlements :- "$APP"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP"
echo "Signed and registered sandboxed local build: $APP"
