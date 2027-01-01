# Sharing & Installing Folio (`v0.3.0`)

Use this guide when sharing a built `Folio` macOS DMG with teammates or testers.

## 1. Download & Install

1. Download the `Folio-0.3.0` `.dmg` file from the release page or shared link.
2. Double-click the `.dmg` to mount it.
3. Drag **Folio.app** into your **Applications** folder.
4. Eject the mounted disk image.
5. Launch **Folio** from **Applications** or Spotlight.

## 2. Notarized Builds & Gatekeeper

Official signed releases are signed with an Apple Developer ID Application certificate and notarized through Apple's notary service. On macOS 13+, notarized builds open normally after you confirm the standard **"Open"** prompt the first time.

## 3. Fallback First-Open Note (Ad-Hoc / Unsigned Test Builds)

If you are testing a local or unsigned preview build and macOS displays **"Folio cannot be opened because the developer cannot be verified"**:

1. Right-click (or Control-click) **Folio.app** in `/Applications`.
2. Choose **Open**, then click **Open** again in the confirmation dialog.
3. Or open **System Settings > Privacy & Security**, scroll to **Security**, and click **Open Anyway**.

Alternatively, if you trust the build source:

```bash
xattr -dr com.apple.quarantine /Applications/Folio.app
```

## 4. Optional: `folio` CLI & MCP Server

To connect Folio to Claude Desktop, Claude Code, Cursor, Codex CLI, VS Code / Copilot, Windsurf, Zed, or ChatGPT Desktop:

1. Open **Folio**.
2. Open the **More (`...`)** menu or press `Cmd+K` and choose **Connect to AI**.
3. Use **CLI & Skills** to install `~/.local/bin/folio` and the bundled `SKILL.md` for Claude or Codex.
4. Use **Clients** to preview the safe config merge (a timestamped `.folio-backup` is always created first).

For plugin manifest details, see [MCP_PLUGINS.md](MCP_PLUGINS.md).
