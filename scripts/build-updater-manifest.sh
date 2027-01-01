#!/usr/bin/env bash
set -euo pipefail

# Build and sign a Tauri v2 updater archive + latest.json manifest for a built Folio.app.
# Usage:
#   scripts/build-updater-manifest.sh <path/to/Folio.app> <version> [output-dir]
#
# Signing key defaults to:
#   /Users/apple/Documents/Documents - M5/folio-signing/folio-updater.key
# Password is retrieved silently from macOS Keychain (service: folio-updater)
# or from TAURI_SIGNING_PRIVATE_KEY_PASSWORD if already set in CI.
# NEVER prints or echoes the private key or password.

if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
  echo "Usage: $0 <path/to/Folio.app> <version> [output-dir]" >&2
  exit 2
fi

APP_PATH="$1"
VERSION="${2#v}"
OUT_DIR="${3:-dist-release}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
KEY_PATH="${TAURI_SIGNING_PRIVATE_KEY_PATH:-/Users/apple/Documents/Documents - M5/folio-signing/folio-updater.key}"
KEYCHAIN_SERVICE="${FOLIO_UPDATER_KEYCHAIN_SERVICE:-folio-updater}"
RELEASE_BASE_URL="${FOLIO_RELEASE_BASE_URL:-https://github.com/edenbuilds/folio/releases/download}"

if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Error: invalid semantic version: $VERSION" >&2
  exit 1
fi

if [ ! -d "$APP_PATH" ]; then
  echo "Error: app bundle not found: $APP_PATH" >&2
  exit 1
fi

if [ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ] && [ ! -f "$KEY_PATH" ]; then
  echo "Error: updater signing key not found at configured path." >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
APP_DIR="$(cd "$(dirname "$APP_PATH")" && pwd)"
APP_NAME="$(basename "$APP_PATH")"
ARCHIVE_NAME="Folio.app.tar.gz"
ARCHIVE_PATH="$OUT_DIR/$ARCHIVE_NAME"
SIG_PATH="${ARCHIVE_PATH}.sig"
MANIFEST_PATH="$OUT_DIR/latest.json"

rm -f "$ARCHIVE_PATH" "$SIG_PATH" "$MANIFEST_PATH"

# Create compressed app archive without macOS AppleDouble metadata files.
COPYFILE_DISABLE=1 tar -czf "$ARCHIVE_PATH" -C "$APP_DIR" "$APP_NAME"

# Resolve signing password silently without ever printing it.
SIGN_PASSWORD=""
if [ -n "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" ]; then
  SIGN_PASSWORD="$TAURI_SIGNING_PRIVATE_KEY_PASSWORD"
elif command -v security >/dev/null 2>&1; then
  SIGN_PASSWORD="$(security find-generic-password -s "$KEYCHAIN_SERVICE" -w 2>/dev/null || true)"
fi

# Sign via Tauri CLI signer. Key and password stay strictly in environment variables.
if [ -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$SIGN_PASSWORD" \
    "$REPO_ROOT/node_modules/.bin/tauri" signer sign "$ARCHIVE_PATH" >/dev/null
else
  TAURI_SIGNING_PRIVATE_KEY_PATH="$KEY_PATH" \
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$SIGN_PASSWORD" \
    "$REPO_ROOT/node_modules/.bin/tauri" signer sign "$ARCHIVE_PATH" >/dev/null
fi
unset SIGN_PASSWORD

if [ ! -s "$SIG_PATH" ]; then
  echo "Error: expected signature file was not created: $SIG_PATH" >&2
  exit 1
fi

DOWNLOAD_URL="${RELEASE_BASE_URL}/v${VERSION}/${ARCHIVE_NAME}"
PUB_DATE="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"

python3 - "$VERSION" "$PUB_DATE" "$DOWNLOAD_URL" "$SIG_PATH" "$MANIFEST_PATH" <<'PY'
import json
import sys

version, pub_date, url, sig_path, out_path = sys.argv[1:6]
with open(sig_path, "r", encoding="utf-8") as f:
    signature = f.read().strip()

if not signature:
    raise SystemExit("Error: empty updater signature")

manifest = {
    "version": version,
    "notes": f"Folio v{version}",
    "pub_date": pub_date,
    "platforms": {
        "darwin-aarch64": {
            "signature": signature,
            "url": url,
        },
        "darwin-x86_64": {
            "signature": signature,
            "url": url,
        },
    },
}

with open(out_path, "w", encoding="utf-8") as f:
    json.dump(manifest, f, indent=2)
    f.write("\n")
PY

echo "Created updater archive: $ARCHIVE_PATH"
echo "Created updater signature: $SIG_PATH"
echo "Created updater manifest: $MANIFEST_PATH"
