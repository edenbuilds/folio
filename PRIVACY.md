# Privacy Policy

**Folio v0.3.0** (`Copyright (c) 2026-2027 Omkar Sonawane / edenbuilds`) is built strictly **local-first** with **zero telemetry**.

## Summary

- **No telemetry or analytics:** Folio sends zero usage metrics, tracking events, crash reports, or device identifiers.
- **No accounts or cloud sync:** Core viewing, editing, search, annotation, PDF inspection, E-Sign, ZIP handling, and format conversion run 100% locally on your Mac.
- **Documents stay on your Mac:** Nothing leaves your machine unless you explicitly enable an external AI endpoint in Document Chat or connect an external AI client to the local `folio-mcp` stdio server.
- **Keychain-only secrets:** Optional BYO API keys and saved E-Sign signatures are stored only in macOS Keychain, never in plaintext config files or logs.
- **Safe backups for config changes:** When using **Connect to AI** to add Folio to an MCP client config file (such as Claude Desktop, Cursor, or Codex CLI), Folio creates a timestamped `.folio-backup` file first and merges only the `folio` server entry, preserving all unrelated servers and secrets.

## Optional External Connections

1. **Document Chat (opt-in):** Local search works completely offline. Connecting to local Ollama or an OpenAI-compatible endpoint is disabled by default at launch. When enabled and you send a prompt, only your question and the matching excerpts are sent to the endpoint you chose.
2. **External AI Actions:** Buttons such as **Open in ChatGPT** or **Open in Claude** only run when clicked by you and open your browser directly.
3. **Connect to AI (`folio-mcp`):** Runs strictly over local stdio transport. When scoped using `FOLIO_MCP_SCOPE_PATHS`, only the selected files or workspace group paths are exposed via `resources/list` and tool calls.
4. **Optional `pandoc` CLI:** If installed on your `PATH`, Folio can invoke it directly with no shell interpolation when you explicitly request a conversion.

## Mac App Store (`mas`) Profile

The sandboxed Mac App Store build disables `reqwest`, `security-framework`, updater plugins, and private macOS APIs at compile time.

## Questions

See [SECURITY.md](SECURITY.md) for security details and vulnerability reporting.
