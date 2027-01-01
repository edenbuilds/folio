#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

MODE="universal"
case "${1:-}" in
  ""|--universal)
    MODE="universal"
    ;;
  --host-only)
    MODE="host"
    ;;
  -h|--help)
    cat <<'EOF'
Usage: scripts/build-mcp-sidecar.sh [--universal|--host-only]

Builds the tiny folio-mcp-shim multicall trampoline in release mode and places
the Tauri sidecar under src-tauri/binaries/folio-mcp-<triple>. At runtime, the
shim execs the sibling `folio` binary with `--folio-mcp` prepended to argv.
  --universal  Build aarch64 + x86_64 and combine with lipo (default)
  --host-only  Build only for the current host target triple
EOF
    exit 0
    ;;
  *)
    echo "Unknown argument: $1" >&2
    echo "Usage: $0 [--universal|--host-only]" >&2
    exit 2
    ;;
esac

if ! command -v cargo >/dev/null && command -v rustup >/dev/null; then
  export PATH="$(dirname "$(rustup which cargo)"):$PATH"
fi

TARGET_DIR="$(cargo metadata --locked --format-version 1 --no-deps |
  node -p 'JSON.parse(require("fs").readFileSync(0)).target_directory')"
OUT_DIR="src-tauri/binaries"
mkdir -p "$OUT_DIR"

if [ "$MODE" = "host" ]; then
  HOST_TRIPLE="$(rustc -vV | awk '/^host:/ { print $2 }')"
  if [ -z "$HOST_TRIPLE" ]; then
    case "$(uname -m)" in
      arm64) HOST_TRIPLE="aarch64-apple-darwin" ;;
      x86_64) HOST_TRIPLE="x86_64-apple-darwin" ;;
      *) echo "Unsupported host architecture: $(uname -m)" >&2; exit 1 ;;
    esac
  fi
  echo "Building folio-mcp shim sidecar for host target: $HOST_TRIPLE"
  cargo build --release --locked -p folio-mcp-shim --target "$HOST_TRIPLE"
  SRC="$TARGET_DIR/$HOST_TRIPLE/release/folio-mcp-shim"
  DEST="$OUT_DIR/folio-mcp-$HOST_TRIPLE"
  cp "$SRC" "$DEST"
  chmod +x "$DEST"
  BYTES="$(stat -f%z "$DEST")"
  echo "Built sidecar: $DEST (${BYTES} bytes, $(lipo -archs "$DEST" 2>/dev/null || uname -m))"
  exit 0
fi

echo "Building folio-mcp universal shim sidecar (aarch64-apple-darwin + x86_64-apple-darwin)"
cargo build --release --locked -p folio-mcp-shim --target aarch64-apple-darwin
cargo build --release --locked -p folio-mcp-shim --target x86_64-apple-darwin

ARM_BIN="$TARGET_DIR/aarch64-apple-darwin/release/folio-mcp-shim"
X64_BIN="$TARGET_DIR/x86_64-apple-darwin/release/folio-mcp-shim"
ARM_DEST="$OUT_DIR/folio-mcp-aarch64-apple-darwin"
X64_DEST="$OUT_DIR/folio-mcp-x86_64-apple-darwin"
DEST="$OUT_DIR/folio-mcp-universal-apple-darwin"

cp "$ARM_BIN" "$ARM_DEST"
cp "$X64_BIN" "$X64_DEST"
lipo -create -output "$DEST" "$ARM_BIN" "$X64_BIN"
chmod +x "$ARM_DEST" "$X64_DEST" "$DEST"

ARCHS="$(lipo -archs "$DEST")"
ARM_BYTES="$(stat -f%z "$ARM_DEST")"
X64_BYTES="$(stat -f%z "$X64_DEST")"
UNI_BYTES="$(stat -f%z "$DEST")"
echo "Built sidecars: $ARM_DEST (${ARM_BYTES} bytes), $X64_DEST (${X64_BYTES} bytes), $DEST (${UNI_BYTES} bytes, $ARCHS)"
[[ "$ARCHS" == *"arm64"* && "$ARCHS" == *"x86_64"* ]] || {
  echo "Error: expected arm64 and x86_64 in $DEST, got: $ARCHS" >&2
  exit 1
}
