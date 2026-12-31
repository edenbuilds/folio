cask "folio" do
  version "0.1.0"
  sha256 :no_check # TEMPLATE ONLY: replace with real 64-hex SHA-256 via materialize-cask.sh

  url "https://github.com/<GITHUB_OWNER>/folio/releases/download/v#{version}/Folio-#{version}-universal.dmg"
  name "Folio"
  desc "Read-only viewer for Markdown, spreadsheets, Word and PDF documents"
  homepage "https://github.com/<GITHUB_OWNER>/folio"

  livecheck do
    url :url
    strategy :github_latest
  end

  auto_updates true
  depends_on macos: ">= :ventura"

  app "Folio.app"

  # Conservative zap stanza scoped strictly to app.folioviewer.mac bundle ID.
  # Does NOT touch user documents or shared folders.
  # Note: OSS and MAS builds share bundle identifier app.folioviewer.mac, so
  # zapping removes sandbox container data for both distributions if installed.
  zap trash: [
    "~/Library/Application Scripts/app.folioviewer.mac",
    "~/Library/Application Support/app.folioviewer.mac",
    "~/Library/Caches/app.folioviewer.mac",
    "~/Library/Containers/app.folioviewer.mac",
    "~/Library/Preferences/app.folioviewer.mac.plist",
    "~/Library/Saved Application State/app.folioviewer.mac.savedState",
  ]
end
