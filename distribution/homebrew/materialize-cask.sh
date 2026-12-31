#!/usr/bin/env bash
set -euo pipefail

# Materializes the final Homebrew cask definition once a real signed DMG exists.
# Usage: ./distribution/homebrew/materialize-cask.sh <github-owner> <version> <sha256>

OWNER="${1:?Usage: $0 <github-owner> <version> <sha256>}"
VERSION="${2:?Missing semantic version}"
SHA256="${3:?Missing 64-char lowercase SHA-256}"

if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Invalid semantic version: $VERSION" >&2
  exit 1
fi

if ! [[ "$SHA256" =~ ^[0-9a-f]{64}$ ]]; then
  echo "Invalid SHA-256 digest (expected 64 lowercase hex chars): $SHA256" >&2
  exit 1
fi

OUT_OFFICIAL="distribution/homebrew/folio.rb"
OUT_TAP="distribution/homebrew-tap/Casks/folio.rb"
mkdir -p "$(dirname "$OUT_TAP")"

cat > "$OUT_OFFICIAL" <<EOF
cask "folio" do
  version "${VERSION}"
  sha256 "${SHA256}"

  url "https://github.com/${OWNER}/folio/releases/download/v#{version}/Folio-#{version}-universal.dmg"
  name "Folio"
  desc "Read-only viewer for Markdown, spreadsheets, Word and PDF documents"
  homepage "https://github.com/${OWNER}/folio"

  livecheck do
    url :url
    strategy :github_latest
  end

  auto_updates true
  depends_on macos: ">= :ventura"

  app "Folio.app"

  zap trash: [
    "~/Library/Application Scripts/app.folioviewer.mac",
    "~/Library/Application Support/app.folioviewer.mac",
    "~/Library/Caches/app.folioviewer.mac",
    "~/Library/Containers/app.folioviewer.mac",
    "~/Library/Preferences/app.folioviewer.mac.plist",
    "~/Library/Saved Application State/app.folioviewer.mac.savedState",
  ]
end
EOF

cp "$OUT_OFFICIAL" "$OUT_TAP"
echo "Materialized $OUT_OFFICIAL and $OUT_TAP"
