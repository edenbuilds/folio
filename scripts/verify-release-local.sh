#!/usr/bin/env bash
set -euo pipefail

# Local release verification equivalent to .github/workflows/ci.yml and release.yml
# while hosted GitHub Actions billing is paused.
#
# Usage:
#   scripts/verify-release-local.sh [path/to/Folio-X.Y.Z-arm64.dmg]
#   scripts/verify-release-local.sh --dmg path/to/Folio-X.Y.Z-universal.dmg

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

DMG_PATH=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --dmg)
      if [ "$#" -lt 2 ]; then
        echo "Error: --dmg requires a path" >&2
        exit 2
      fi
      DMG_PATH="$2"
      shift 2
      ;;
    -h|--help)
      echo "Usage: $0 [--dmg <path/to/Folio-arm64-or-universal.dmg>]"
      exit 0
      ;;
    -*)
      echo "Unknown option: $1" >&2
      exit 2
      ;;
    *)
      DMG_PATH="$1"
      shift
      ;;
  esac
done

PASS=0
WARN=0
FAIL=0

ok()   { echo "[PASS] $1"; PASS=$((PASS + 1)); }
warn() { echo "[WARN] $1"; WARN=$((WARN + 1)); }
fail() { echo "[FAIL] $1"; FAIL=$((FAIL + 1)); }

echo "=== Folio Local Release Verification ==="

# 1. Secret leak scan across git-tracked files (never prints matched secret contents).
echo "--- Secret scan ---"
SECRET_PATTERN='(-----BEGIN (RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,}|sk-[A-Za-z0-9]{32,}|xox[baprs]-[A-Za-z0-9-]{10,}|untrusted comment: minisign secret key)'
if git grep -l -E "$SECRET_PATTERN" -- . ':!scripts/verify-release-local.sh' >/dev/null 2>&1; then
  fail "Potential secret pattern found in tracked files:"
  git grep -l -E "$SECRET_PATTERN" -- . ':!scripts/verify-release-local.sh' | sed 's/^/  - /'
else
  ok "No secret patterns detected in git-tracked files"
fi

# 2. Frontend typecheck, production build, and Node tests.
echo "--- Frontend checks ---"
if npm run typecheck; then
  ok "npm run typecheck"
else
  fail "npm run typecheck"
fi

if npm run build; then
  ok "npm run build"
else
  fail "npm run build"
fi

if node --test tests/*.test.mjs; then
  ok "node --test tests/*.test.mjs"
else
  fail "node --test tests/*.test.mjs"
fi

# 3. Rust workspace tests (includes folio-core, folio-mcp, and folio desktop shell).
echo "--- Rust workspace checks ---"
if cargo test --workspace --locked; then
  ok "cargo test --workspace --locked"
else
  fail "cargo test --workspace --locked"
fi

# 4. Feature isolation check (OSS has updater, MAS excludes updater and private APIs).
if cargo tree --locked -p folio --no-default-features --features oss --depth 1 | grep -q "tauri-plugin-updater"; then
  ok "OSS build includes tauri-plugin-updater"
else
  fail "OSS build missing tauri-plugin-updater"
fi

MAS_GRAPH="$(cargo tree --locked -p folio --no-default-features --features mas -e features)"
if grep -qE 'tauri-plugin-updater|macos-private-api' <<<"$MAS_GRAPH"; then
  fail "MAS feature graph leaked updater or macos-private-api"
else
  ok "MAS feature graph excludes updater and macos-private-api"
fi

# 5. Optional DMG verification (size, mount, universal archs, codesign, spctl, MCP smoke).
if [ -n "$DMG_PATH" ]; then
  echo "--- DMG verification: $DMG_PATH ---"
  if [ ! -f "$DMG_PATH" ]; then
    fail "DMG not found: $DMG_PATH"
  else
    DMG_BYTES="$(stat -f%z "$DMG_PATH")"
    MAX_BYTES=$((10 * 1024 * 1024))
    DMG_MB="$(python3 -c "print(f'{$DMG_BYTES / (1024 * 1024):.2f}')")"
    DMG_BASE="$(basename "$DMG_PATH")"
    IS_ARM64_DMG=0
    case "$DMG_BASE" in
      *arm64*|*aarch64*) IS_ARM64_DMG=1 ;;
    esac
    if [ "$IS_ARM64_DMG" -eq 1 ]; then
      if [ "$DMG_BYTES" -lt "$MAX_BYTES" ]; then
        ok "arm64 DMG size is ${DMG_MB} MB (${DMG_BYTES} bytes < 10 MB limit)"
      else
        fail "arm64 DMG size is ${DMG_MB} MB (${DMG_BYTES} bytes >= 10 MB limit)"
      fi
    elif [[ "$DMG_BASE" == *universal* ]]; then
      ok "Universal DMG size is ${DMG_MB} MB (${DMG_BYTES} bytes; carries 2 architectures, 10 MB limit enforced on arm64 DMGs)"
    elif [ "$DMG_BYTES" -lt "$MAX_BYTES" ]; then
      ok "DMG size is ${DMG_MB} MB (${DMG_BYTES} bytes < 10 MB limit)"
    else
      warn "DMG size is ${DMG_MB} MB (${DMG_BYTES} bytes; filename does not specify arm64 or universal)"
    fi

    MOUNT_DIR="$(mktemp -d)"
    cleanup_mount() {
      if mount | grep -q "on ${MOUNT_DIR} "; then
        hdiutil detach "$MOUNT_DIR" >/dev/null 2>&1 || hdiutil detach -force "$MOUNT_DIR" >/dev/null 2>&1 || true
      fi
      rm -rf "$MOUNT_DIR"
    }
    trap cleanup_mount EXIT

    if hdiutil attach -nobrowse -readonly -mountpoint "$MOUNT_DIR" "$DMG_PATH" >/dev/null; then
      ok "Mounted DMG read-only"

      if [ -L "$MOUNT_DIR/Applications" ]; then
        ok "DMG contains /Applications symlink"
      else
        warn "DMG missing /Applications symlink"
      fi

      APP_PATH="$MOUNT_DIR/Folio.app"
      MAIN_BIN="$APP_PATH/Contents/MacOS/folio"
      MCP_BIN="$APP_PATH/Contents/MacOS/folio-mcp"

      if [ -d "$APP_PATH" ]; then
        for BIN in "$MAIN_BIN" "$MCP_BIN"; do
          if [ ! -x "$BIN" ]; then
            fail "Missing executable: $BIN"
            continue
          fi
          ARCHS="$(lipo -archs "$BIN")"
          if [ "$IS_ARM64_DMG" -eq 1 ]; then
            if [[ "$ARCHS" == *"arm64"* ]]; then
              ok "arm64 arch on $(basename "$BIN"): $ARCHS"
            else
              fail "Expected arm64 on $(basename "$BIN"), got: $ARCHS"
            fi
          elif [[ "$ARCHS" == *"arm64"* && "$ARCHS" == *"x86_64"* ]]; then
            ok "Universal archs on $(basename "$BIN"): $ARCHS"
          else
            fail "Expected arm64 + x86_64 on $(basename "$BIN"), got: $ARCHS"
          fi
          if codesign --verify --strict --verbose=2 "$BIN" >/dev/null 2>&1; then
            ok "codesign --verify --strict passed on $(basename "$BIN")"
          else
            fail "codesign --verify --strict failed on $(basename "$BIN")"
          fi
        done

        if codesign --verify --deep --strict --verbose=2 "$APP_PATH" >/dev/null 2>&1; then
          ok "codesign --verify --deep --strict passed on Folio.app"
        else
          fail "codesign --verify --deep --strict failed on Folio.app"
        fi

        if spctl --assess --type open --context context:primary-signature --verbose "$DMG_PATH" >/dev/null 2>&1; then
          ok "spctl --assess accepted DMG"
        else
          fail "spctl --assess rejected DMG"
        fi

        if printf '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"local-verify","version":"1.0"}}}\n' \
          | "$MCP_BIN" 2>/dev/null | grep -q '"protocolVersion"'; then
          ok "Bundled folio-mcp responded to MCP initialize"
        else
          fail "Bundled folio-mcp failed MCP initialize smoke test"
        fi
      else
        fail "Folio.app not found inside DMG"
      fi

      hdiutil detach "$MOUNT_DIR" >/dev/null 2>&1 || true
      trap - EXIT
      rm -rf "$MOUNT_DIR"
    else
      fail "Failed to mount DMG read-only: $DMG_PATH"
    fi
  fi
else
  warn "No DMG path passed; skipped DMG size, lipo, codesign, spctl, and MCP smoke checks"
fi

echo "=== Summary: PASS=$PASS WARN=$WARN FAIL=$FAIL ==="
[ "$FAIL" -eq 0 ]
