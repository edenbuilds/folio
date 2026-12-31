#!/usr/bin/env bash
set -euo pipefail

# One-click local installer for Folio + folio-mcp.
# Safe: installs into /Applications and ~/.local/bin (no sudo required).

ROOT="$(cd "$(dirname "$0")" && pwd)"
APP_SRC="$ROOT/target/release/bundle/macos/Folio.app"
APP_DST="/Applications/Folio.app"
MCP_SRC="$ROOT/target/release/folio-mcp"
BIN_DIR="$HOME/.local/bin"
MCP_DST="$BIN_DIR/folio-mcp"

echo "Installing Folio..."

if [ ! -d "$APP_SRC" ]; then
  echo "Building Folio.app (first run only)..."
  export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.cargo/bin:$PATH"
  (cd "$ROOT" && npm run tauri build -- --bundles app -- --locked --no-default-features --features mas)
fi

rm -rf "$APP_DST"
cp -R "$APP_SRC" "$APP_DST"

# Ad-hoc sandbox sign if unsigned locally (preserves App Sandbox + read-only access)
if ! codesign --verify --strict "$APP_DST" >/dev/null 2>&1; then
  PLIST="$(mktemp -t folio-sandbox.XXXXXX.plist)"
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
  codesign --force --sign - --entitlements "$PLIST" "$APP_DST"
fi

# Register file associations with Finder LaunchServices
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP_DST"

# Install folio-mcp CLI / stdio MCP server if built
if [ -f "$MCP_SRC" ]; then
  mkdir -p "$BIN_DIR"
  cp "$MCP_SRC" "$MCP_DST"
  chmod +x "$MCP_DST"
fi

echo ""
echo "Installed:"
echo "  App: $APP_DST"
[ -f "$MCP_DST" ] && echo "  MCP: $MCP_DST"
echo ""
echo "Tip: Right-click any .md, .csv, .xlsx, .ods, or .docx in Finder ->"
echo "     Get Info -> Open with: Folio -> Change All..."
echo ""
echo "MCP config snippet (Claude Desktop / Cursor / T3 Code):"
echo "  {\"mcpServers\":{\"folio\":{\"command\":\"$MCP_DST\"}}}"
echo ""

# Launch Folio cleanly with the bundled sample document on first open
if [ -f "$ROOT/tests/fixtures/sample.md" ]; then
  open -a "$APP_DST" "$ROOT/tests/fixtures/sample.md"
else
  open -a "$APP_DST"
fi
