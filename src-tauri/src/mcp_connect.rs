use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const BUNDLED_SKILL_MD: &str = include_str!("../../skills/folio/SKILL.md");

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct McpClientStatus {
    pub id: String,
    pub name: String,
    pub description: String,
    pub config_path: Option<String>,
    pub config_format: String,
    pub status: String, // "connected" | "detected" | "not_installed"
    pub can_auto_connect: bool,
    pub cli_command: String,
    pub config_snippet: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpMergePreview {
    pub client_id: String,
    pub client_name: String,
    pub config_path: Option<String>,
    pub before: String,
    pub after: String,
    pub cli_command: String,
    pub snippet: String,
    pub will_create_file: bool,
    pub already_connected: bool,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpConnectResult {
    pub client_id: String,
    pub config_path: String,
    pub backup_path: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone)]
struct ClientSpec {
    id: &'static str,
    name: &'static str,
    description: &'static str,
    rel_config_path: Option<&'static str>,
    app_paths: &'static [&'static str],
    config_format: &'static str, // "json" | "toml" | "snippet"
    json_key: &'static str,
    can_auto_connect: bool,
    note: Option<&'static str>,
}

const CLIENT_SPECS: &[ClientSpec] = &[
    ClientSpec {
        id: "claude-desktop",
        name: "Claude Desktop",
        description: "Anthropic desktop app via mcpServers JSON config.",
        rel_config_path: Some("Library/Application Support/Claude/claude_desktop_config.json"),
        app_paths: &["/Applications/Claude.app"],
        config_format: "json",
        json_key: "mcpServers",
        can_auto_connect: true,
        note: None,
    },
    ClientSpec {
        id: "claude-code",
        name: "Claude Code",
        description: "Anthropic terminal agent via ~/.claude.json or CLI.",
        rel_config_path: Some(".claude.json"),
        app_paths: &[],
        config_format: "json",
        json_key: "mcpServers",
        can_auto_connect: true,
        note: None,
    },
    ClientSpec {
        id: "cursor",
        name: "Cursor",
        description: "AI code editor via global ~/.cursor/mcp.json.",
        rel_config_path: Some(".cursor/mcp.json"),
        app_paths: &["/Applications/Cursor.app"],
        config_format: "json",
        json_key: "mcpServers",
        can_auto_connect: true,
        note: None,
    },
    ClientSpec {
        id: "codex-cli",
        name: "Codex CLI",
        description: "OpenAI Codex agent via ~/.codex/config.toml.",
        rel_config_path: Some(".codex/config.toml"),
        app_paths: &[],
        config_format: "toml",
        json_key: "",
        can_auto_connect: true,
        note: None,
    },
    ClientSpec {
        id: "vscode",
        name: "VS Code / Copilot",
        description: "GitHub Copilot MCP config (stdio transport).",
        rel_config_path: Some("Library/Application Support/Code/User/mcp.json"),
        app_paths: &["/Applications/Visual Studio Code.app"],
        config_format: "json",
        json_key: "servers",
        can_auto_connect: true,
        note: None,
    },
    ClientSpec {
        id: "windsurf",
        name: "Windsurf",
        description: "Codeium Windsurf IDE via mcp_config.json.",
        rel_config_path: Some(".codeium/windsurf/mcp_config.json"),
        app_paths: &["/Applications/Windsurf.app"],
        config_format: "json",
        json_key: "mcpServers",
        can_auto_connect: true,
        note: None,
    },
    ClientSpec {
        id: "zed",
        name: "Zed",
        description: "Zed editor context_servers in settings.json.",
        rel_config_path: Some(".config/zed/settings.json"),
        app_paths: &["/Applications/Zed.app"],
        config_format: "json",
        json_key: "context_servers",
        can_auto_connect: true,
        note: None,
    },
    ClientSpec {
        id: "chatgpt-desktop",
        name: "ChatGPT Desktop",
        description: "OpenAI macOS app MCP config or manual connector setup.",
        rel_config_path: Some("Library/Application Support/com.openai.chat/mcp.json"),
        app_paths: &["/Applications/ChatGPT.app"],
        config_format: "json",
        json_key: "mcpServers",
        can_auto_connect: true,
        note: Some("If your ChatGPT Desktop build uses remote connectors only, copy the JSON snippet or use Codex CLI locally."),
    },
    ClientSpec {
        id: "generic",
        name: "Generic MCP Client",
        description: "Standard stdio JSON configuration for any MCP host.",
        rel_config_path: None,
        app_paths: &[],
        config_format: "snippet",
        json_key: "mcpServers",
        can_auto_connect: false,
        note: Some("Paste this snippet into any MCP-compatible client that supports stdio servers."),
    },
];

fn find_spec(client_id: &str) -> Result<&'static ClientSpec, String> {
    CLIENT_SPECS
        .iter()
        .find(|c| c.id == client_id)
        .ok_or_else(|| format!("Unknown MCP client id: {client_id}"))
}

fn user_home_dir() -> Result<PathBuf, String> {
    std::env::var_os("HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "Could not determine HOME directory.".to_string())
}

pub fn resolve_mcp_binary(home_dir: &Path) -> String {
    if let Ok(explicit) = std::env::var("FOLIO_MCP_BIN") {
        let p = PathBuf::from(explicit.trim());
        if !explicit.trim().is_empty() && p.exists() {
            return p.to_string_lossy().into_owned();
        }
    }
    let local_bin = home_dir.join(".local/bin/folio-mcp");
    if local_bin.exists() {
        return local_bin.to_string_lossy().into_owned();
    }
    let usr_local = PathBuf::from("/usr/local/bin/folio-mcp");
    if usr_local.exists() {
        return usr_local.to_string_lossy().into_owned();
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let sibling = dir.join("folio-mcp");
            if sibling.exists() {
                return sibling.to_string_lossy().into_owned();
            }
            // Release workspace fallback relative to target/debug/folio
            let dev_bin = dir.join("folio-mcp");
            if dev_bin.exists() {
                return dev_bin.to_string_lossy().into_owned();
            }
        }
    }
    local_bin.to_string_lossy().into_owned()
}

fn normalize_scope_paths(scope_paths: Option<&[String]>) -> Vec<String> {
    let Some(list) = scope_paths else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for raw in list {
        let trimmed = raw.trim();
        if !trimmed.is_empty() && !out.iter().any(|existing| existing == trimmed) {
            out.push(trimmed.to_string());
        }
    }
    out
}

fn scope_env_value(scope_paths: &[String]) -> Option<String> {
    if scope_paths.is_empty() {
        None
    } else {
        Some(scope_paths.join(":"))
    }
}

fn shell_quote(s: &str) -> String {
    if s.chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '.' | '-' | '_' | ':' | '@'))
    {
        s.to_string()
    } else {
        format!("'{}'", s.replace('\'', "'\"'\"'"))
    }
}

fn build_cli_command(spec: &ClientSpec, mcp_bin: &str, scope_paths: &[String]) -> String {
    let bin = shell_quote(mcp_bin);
    let env_val = scope_env_value(scope_paths);
    match spec.id {
        "claude-code" => {
            if let Some(ev) = env_val {
                format!("claude mcp add folio -e FOLIO_MCP_SCOPE_PATHS={} -- {bin}", shell_quote(&ev))
            } else {
                format!("claude mcp add folio -- {bin}")
            }
        }
        "codex-cli" => {
            if let Some(ev) = env_val {
                format!("codex mcp add folio --env FOLIO_MCP_SCOPE_PATHS={} -- {bin}", shell_quote(&ev))
            } else {
                format!("codex mcp add folio -- {bin}")
            }
        }
        _ => {
            if let Some(ev) = env_val {
                format!("FOLIO_MCP_SCOPE_PATHS={} {bin}", shell_quote(&ev))
            } else {
                format!("{bin}")
            }
        }
    }
}

fn build_json_entry(spec: &ClientSpec, mcp_bin: &str, scope_paths: &[String]) -> Value {
    let env_val = scope_env_value(scope_paths);
    match spec.id {
        "vscode" => {
            let mut obj = Map::new();
            obj.insert("type".to_string(), json!("stdio"));
            obj.insert("command".to_string(), json!(mcp_bin));
            obj.insert("args".to_string(), json!([]));
            if let Some(ev) = env_val {
                obj.insert("env".to_string(), json!({ "FOLIO_MCP_SCOPE_PATHS": ev }));
            }
            Value::Object(obj)
        }
        "zed" => {
            let mut cmd_obj = Map::new();
            cmd_obj.insert("path".to_string(), json!(mcp_bin));
            cmd_obj.insert("args".to_string(), json!([]));
            if let Some(ev) = env_val {
                cmd_obj.insert("env".to_string(), json!({ "FOLIO_MCP_SCOPE_PATHS": ev }));
            }
            let mut obj = Map::new();
            obj.insert("source".to_string(), json!("custom"));
            obj.insert("command".to_string(), Value::Object(cmd_obj));
            Value::Object(obj)
        }
        _ => {
            let mut obj = Map::new();
            obj.insert("command".to_string(), json!(mcp_bin));
            obj.insert("args".to_string(), json!([]));
            if let Some(ev) = env_val {
                obj.insert("env".to_string(), json!({ "FOLIO_MCP_SCOPE_PATHS": ev }));
            }
            Value::Object(obj)
        }
    }
}

fn build_config_snippet(spec: &ClientSpec, mcp_bin: &str, scope_paths: &[String]) -> String {
    if spec.config_format == "toml" {
        return build_toml_block(mcp_bin, scope_paths);
    }
    let entry = build_json_entry(spec, mcp_bin, scope_paths);
    let key = if spec.json_key.is_empty() {
        "mcpServers"
    } else {
        spec.json_key
    };
    let wrapper = json!({ key: { "folio": entry } });
    serde_json::to_string_pretty(&wrapper).unwrap_or_else(|_| "{}".to_string())
}

fn toml_escape_string(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn build_toml_block(mcp_bin: &str, scope_paths: &[String]) -> String {
    let mut block = format!(
        "[mcp_servers.folio]\ncommand = {}\nargs = []\n",
        toml_escape_string(mcp_bin)
    );
    if let Some(ev) = scope_env_value(scope_paths) {
        block.push_str(&format!(
            "\n[mcp_servers.folio.env]\nFOLIO_MCP_SCOPE_PATHS = {}\n",
            toml_escape_string(&ev)
        ));
    }
    block
}

fn is_folio_toml_header(line: &str) -> bool {
    let t = line.trim();
    t == "[mcp_servers.folio]"
        || t == "[mcp_servers.\"folio\"]"
        || t == "[mcp_servers.folio.env]"
        || t == "[mcp_servers.\"folio\".env]"
}

fn is_any_toml_header(line: &str) -> bool {
    let t = line.trim();
    t.starts_with('[') && t.ends_with(']') && !t.starts_with("[[")
        || (t.starts_with("[[") && t.ends_with("]]"))
}

pub fn has_folio_toml(content: &str) -> bool {
    content.lines().any(is_folio_toml_header)
}

pub fn remove_folio_from_toml(content: &str) -> String {
    let mut kept_lines: Vec<&str> = Vec::new();
    let mut skipping = false;

    for line in content.lines() {
        if is_any_toml_header(line) {
            if is_folio_toml_header(line) {
                skipping = true;
                continue;
            }
            skipping = false;
        }
        if !skipping {
            kept_lines.push(line);
        }
    }

    // Trim excessive trailing blank lines while keeping a single trailing newline if non-empty.
    while kept_lines.last().map(|l| l.trim().is_empty()).unwrap_or(false) {
        kept_lines.pop();
    }
    if kept_lines.is_empty() {
        String::new()
    } else {
        let mut out = kept_lines.join("\n");
        out.push('\n');
        out
    }
}

pub fn merge_folio_into_toml(existing: &str, mcp_bin: &str, scope_paths: &[String]) -> String {
    let cleaned = remove_folio_from_toml(existing);
    let block = build_toml_block(mcp_bin, scope_paths);
    if cleaned.trim().is_empty() {
        block
    } else {
        format!("{}\n{}", cleaned, block)
    }
}

pub fn has_folio_json(content: &str, json_key: &str) -> bool {
    let Ok(val) = serde_json::from_str::<Value>(content) else {
        return false;
    };
    val.get(json_key)
        .and_then(|v| v.as_object())
        .map(|obj| obj.contains_key("folio"))
        .unwrap_or(false)
}

pub fn merge_folio_into_json(
    existing: &str,
    json_key: &str,
    entry: Value,
) -> Result<String, String> {
    let mut root: Value = if existing.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str(existing)
            .map_err(|e| format!("Existing JSON config is invalid ({e}). Refusing to overwrite."))?
    };

    let root_obj = root
        .as_object_mut()
        .ok_or_else(|| "Existing JSON config root is not an object.".to_string())?;

    let servers_val = root_obj
        .entry(json_key.to_string())
        .or_insert_with(|| Value::Object(Map::new()));
    let servers_obj = servers_val
        .as_object_mut()
        .ok_or_else(|| format!("Config key \"{json_key}\" is not a JSON object."))?;
    servers_obj.insert("folio".to_string(), entry);

    let mut rendered =
        serde_json::to_string_pretty(&root).map_err(|e| format!("Failed to serialize JSON: {e}"))?;
    rendered.push('\n');
    Ok(rendered)
}

pub fn remove_folio_from_json(existing: &str, json_key: &str) -> Result<(String, bool), String> {
    if existing.trim().is_empty() {
        return Ok((existing.to_string(), false));
    }
    let mut root: Value = serde_json::from_str(existing)
        .map_err(|e| format!("Existing JSON config is invalid ({e}). Refusing to modify."))?;
    let mut removed = false;
    if let Some(servers_obj) = root.get_mut(json_key).and_then(|v| v.as_object_mut()) {
        removed = servers_obj.remove("folio").is_some();
    }
    let mut rendered =
        serde_json::to_string_pretty(&root).map_err(|e| format!("Failed to serialize JSON: {e}"))?;
    rendered.push('\n');
    Ok((rendered, removed))
}

fn unix_timestamp() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn create_backup(path: &Path) -> Result<Option<PathBuf>, String> {
    if !path.exists() {
        return Ok(None);
    }
    let ts = unix_timestamp();
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("config");
    let backup_name = format!("{file_name}.folio-backup-{ts}");
    let backup_path = path.with_file_name(backup_name);
    fs::copy(path, &backup_path)
        .map_err(|e| format!("Failed to create backup at {}: {e}", backup_path.display()))?;
    Ok(Some(backup_path))
}

fn write_atomic(path: &Path, contents: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directory {}: {e}", parent.display()))?;
    }
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("config");
    let tmp_name = format!(
        ".{file_name}.folio-tmp-{}-{}",
        std::process::id(),
        unix_timestamp()
    );
    let tmp_path = path.with_file_name(tmp_name);
    {
        let mut f = fs::File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temp file {}: {e}", tmp_path.display()))?;
        f.write_all(contents.as_bytes())
            .map_err(|e| format!("Failed to write temp file: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("Failed to sync temp file: {e}"))?;
    }
    fs::rename(&tmp_path, path)
        .map_err(|e| format!("Failed to replace {}: {e}", path.display()))?;
    Ok(())
}

pub fn detect_mcp_clients_in_home(home_dir: &Path, mcp_bin: &str) -> Vec<McpClientStatus> {
    CLIENT_SPECS
        .iter()
        .map(|spec| {
            let config_path = spec.rel_config_path.map(|rel| home_dir.join(rel));
            let snippet = build_config_snippet(spec, mcp_bin, &[]);
            let cli_command = build_cli_command(spec, mcp_bin, &[]);

            let status = if let Some(ref cfg_path) = config_path {
                if cfg_path.exists() {
                    let content = fs::read_to_string(cfg_path).unwrap_or_default();
                    let connected = if spec.config_format == "toml" {
                        has_folio_toml(&content)
                    } else {
                        has_folio_json(&content, spec.json_key)
                    };
                    if connected {
                        "connected".to_string()
                    } else {
                        "detected".to_string()
                    }
                } else {
                    let parent_exists = cfg_path
                        .parent()
                        .map(|p| p.exists() && p != home_dir)
                        .unwrap_or(false);
                    let app_exists = spec.app_paths.iter().any(|p| Path::new(p).exists());
                    if parent_exists || app_exists {
                        "detected".to_string()
                    } else {
                        "not_installed".to_string()
                    }
                }
            } else {
                "detected".to_string()
            };

            McpClientStatus {
                id: spec.id.to_string(),
                name: spec.name.to_string(),
                description: spec.description.to_string(),
                config_path: config_path.map(|p| p.to_string_lossy().into_owned()),
                config_format: spec.config_format.to_string(),
                status,
                can_auto_connect: spec.can_auto_connect,
                cli_command,
                config_snippet: snippet,
                note: spec.note.map(|s| s.to_string()),
            }
        })
        .collect()
}

pub fn preview_mcp_config_merge_in_home(
    home_dir: &Path,
    mcp_bin: &str,
    client_id: &str,
    scope_paths: Option<&[String]>,
) -> Result<McpMergePreview, String> {
    let spec = find_spec(client_id)?;
    let normalized_scope = normalize_scope_paths(scope_paths);
    let snippet = build_config_snippet(spec, mcp_bin, &normalized_scope);
    let cli_command = build_cli_command(spec, mcp_bin, &normalized_scope);

    let Some(rel_path) = spec.rel_config_path else {
        return Ok(McpMergePreview {
            client_id: spec.id.to_string(),
            client_name: spec.name.to_string(),
            config_path: None,
            before: String::new(),
            after: snippet.clone(),
            cli_command,
            snippet,
            will_create_file: false,
            already_connected: false,
            note: spec.note.map(|s| s.to_string()),
        });
    };

    let cfg_path = home_dir.join(rel_path);
    let will_create_file = !cfg_path.exists();
    let before = if will_create_file {
        String::new()
    } else {
        fs::read_to_string(&cfg_path)
            .map_err(|e| format!("Failed to read {}: {e}", cfg_path.display()))?
    };

    let (already_connected, after) = if spec.config_format == "toml" {
        (
            has_folio_toml(&before),
            merge_folio_into_toml(&before, mcp_bin, &normalized_scope),
        )
    } else {
        let entry = build_json_entry(spec, mcp_bin, &normalized_scope);
        (
            has_folio_json(&before, spec.json_key),
            merge_folio_into_json(&before, spec.json_key, entry)?,
        )
    };

    Ok(McpMergePreview {
        client_id: spec.id.to_string(),
        client_name: spec.name.to_string(),
        config_path: Some(cfg_path.to_string_lossy().into_owned()),
        before,
        after,
        cli_command,
        snippet,
        will_create_file,
        already_connected,
        note: spec.note.map(|s| s.to_string()),
    })
}

pub fn connect_mcp_client_in_home(
    home_dir: &Path,
    mcp_bin: &str,
    client_id: &str,
    scope_paths: Option<&[String]>,
) -> Result<McpConnectResult, String> {
    let spec = find_spec(client_id)?;
    if !spec.can_auto_connect {
        return Err(format!("{} uses a copyable snippet rather than auto-connect.", spec.name));
    }
    let rel_path = spec
        .rel_config_path
        .ok_or_else(|| format!("{} has no config path.", spec.name))?;
    let cfg_path = home_dir.join(rel_path);
    let preview = preview_mcp_config_merge_in_home(home_dir, mcp_bin, client_id, scope_paths)?;
    let backup_path = create_backup(&cfg_path)?;
    write_atomic(&cfg_path, &preview.after)?;

    let scope_note = if normalize_scope_paths(scope_paths).is_empty() {
        String::new()
    } else {
        " (scoped)".to_string()
    };
    Ok(McpConnectResult {
        client_id: spec.id.to_string(),
        config_path: cfg_path.to_string_lossy().into_owned(),
        backup_path: backup_path.map(|p| p.to_string_lossy().into_owned()),
        message: format!("Connected Folio to {}{scope_note}.", spec.name),
    })
}

pub fn disconnect_mcp_client_in_home(
    home_dir: &Path,
    client_id: &str,
) -> Result<String, String> {
    let spec = find_spec(client_id)?;
    if !spec.can_auto_connect {
        return Err(format!("{} does not have a managed config file.", spec.name));
    }
    let rel_path = spec
        .rel_config_path
        .ok_or_else(|| format!("{} has no config path.", spec.name))?;
    let cfg_path = home_dir.join(rel_path);
    if !cfg_path.exists() {
        return Ok(format!("{} config file was not found. Nothing changed.", spec.name));
    }

    let existing = fs::read_to_string(&cfg_path)
        .map_err(|e| format!("Failed to read {}: {e}", cfg_path.display()))?;

    let (updated, removed) = if spec.config_format == "toml" {
        let had = has_folio_toml(&existing);
        (remove_folio_from_toml(&existing), had)
    } else {
        remove_folio_from_json(&existing, spec.json_key)?
    };

    if !removed {
        return Ok(format!("Folio was not configured in {}. Nothing changed.", spec.name));
    }

    let _backup = create_backup(&cfg_path)?;
    write_atomic(&cfg_path, &updated)?;
    Ok(format!("Disconnected Folio from {}. Other servers were preserved.", spec.name))
}

pub fn build_folio_cli_script(mcp_bin: &str) -> String {
    let quoted_mcp = shell_quote(mcp_bin);
    format!(
        r#"#!/usr/bin/env bash
set -euo pipefail

MCP_BIN={quoted_mcp}

usage() {{
  cat <<'EOF'
folio - Local macOS document viewer, inspector, and MCP CLI

Usage:
  folio open <file>                 Open a document in Folio
  folio mcp                         Start the stdio MCP server (folio-mcp)
  folio inspect <pdf>               Inspect PDF structure and Markdown
  folio search <path> <query>       Search text inside a document
  folio export <path> [format]      Export document (default: html)
  folio convert <path> <format>     Convert document format via Folio
  folio summary <path>              Print document metadata and outline
  folio --help                      Show this help message
EOF
}}

resolve_mcp() {{
  if [ -x "$MCP_BIN" ]; then
    printf '%s' "$MCP_BIN"
  elif command -v folio-mcp >/dev/null 2>&1; then
    command -v folio-mcp
  elif [ -x "$HOME/.local/bin/folio-mcp" ]; then
    printf '%s' "$HOME/.local/bin/folio-mcp"
  else
    echo "folio-mcp binary not found. Reinstall from Folio > Connect to AI." >&2
    exit 1
  fi
}}

cmd="${{1:-help}}"
if [ $# -gt 0 ]; then shift; fi

case "$cmd" in
  open)
    if [ $# -lt 1 ]; then echo "Usage: folio open <file>" >&2; exit 1; fi
    open -a Folio "$@"
    ;;
  mcp)
    exec "$(resolve_mcp)" "$@"
    ;;
  inspect)
    if [ $# -lt 1 ]; then echo "Usage: folio inspect <pdf>" >&2; exit 1; fi
    exec "$(resolve_mcp)" --json inspect "$1"
    ;;
  search)
    if [ $# -lt 2 ]; then echo "Usage: folio search <path> <query>" >&2; exit 1; fi
    exec "$(resolve_mcp)" --json search "$1" "$2"
    ;;
  export)
    if [ $# -lt 1 ]; then echo "Usage: folio export <path> [html|theme_id]" >&2; exit 1; fi
    path="$1"
    fmt="${{2:-html}}"
    if [ "$fmt" = "html" ]; then
      exec "$(resolve_mcp)" --json html "$path" "${{3:-warm-editorial}}"
    else
      exec "$(resolve_mcp)" --json export "$path" "$fmt"
    fi
    ;;
  convert)
    if [ $# -lt 2 ]; then echo "Usage: folio convert <path> <format>" >&2; exit 1; fi
    exec "$(resolve_mcp)" --json export "$1" "$2"
    ;;
  summary)
    if [ $# -lt 1 ]; then echo "Usage: folio summary <path>" >&2; exit 1; fi
    exec "$(resolve_mcp)" --json summary "$1"
    ;;
  -h|--help|help)
    usage
    ;;
  --version|-v)
    echo "folio 0.3.2"
    ;;
  *)
    echo "Unknown command: $cmd" >&2
    usage >&2
    exit 1
    ;;
esac
"#
    )
}

pub fn install_folio_cli_in_dir(target_dir: &Path, mcp_bin: &str) -> Result<PathBuf, String> {
    fs::create_dir_all(target_dir)
        .map_err(|e| format!("Failed to create {}: {e}", target_dir.display()))?;
    let cli_path = target_dir.join("folio");
    let script = build_folio_cli_script(mcp_bin);
    write_atomic(&cli_path, &script)?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let perms = fs::Permissions::from_mode(0o755);
        fs::set_permissions(&cli_path, perms)
            .map_err(|e| format!("Failed to chmod {}: {e}", cli_path.display()))?;
    }

    Ok(cli_path)
}

pub fn install_folio_skills_in_home(home_dir: &Path, target: &str) -> Result<PathBuf, String> {
    let rel = match target.trim().to_ascii_lowercase().as_str() {
        "claude" => ".claude/skills/folio/SKILL.md",
        "codex" => ".codex/skills/folio/SKILL.md",
        other => return Err(format!("Unsupported skills target: {other}. Use 'claude' or 'codex'.")),
    };
    let dest = home_dir.join(rel);
    write_atomic(&dest, BUNDLED_SKILL_MD)?;
    Ok(dest)
}

// --- Tauri IPC Commands ---

#[tauri::command]
pub fn detect_mcp_clients() -> Result<Vec<McpClientStatus>, String> {
    let home = user_home_dir()?;
    let mcp_bin = resolve_mcp_binary(&home);
    Ok(detect_mcp_clients_in_home(&home, &mcp_bin))
}

#[tauri::command]
pub fn preview_mcp_config_merge(
    client_id: String,
    scope_paths: Option<Vec<String>>,
) -> Result<McpMergePreview, String> {
    let home = user_home_dir()?;
    let mcp_bin = resolve_mcp_binary(&home);
    preview_mcp_config_merge_in_home(&home, &mcp_bin, &client_id, scope_paths.as_deref())
}

#[tauri::command]
pub fn connect_mcp_client(
    client_id: String,
    scope_paths: Option<Vec<String>>,
) -> Result<McpConnectResult, String> {
    let home = user_home_dir()?;
    let mcp_bin = resolve_mcp_binary(&home);
    connect_mcp_client_in_home(&home, &mcp_bin, &client_id, scope_paths.as_deref())
}

#[tauri::command]
pub fn disconnect_mcp_client(client_id: String) -> Result<String, String> {
    let home = user_home_dir()?;
    disconnect_mcp_client_in_home(&home, &client_id)
}

#[tauri::command]
pub fn install_folio_cli(target_dir: Option<String>) -> Result<String, String> {
    let home = user_home_dir()?;
    let mcp_bin = resolve_mcp_binary(&home);
    let dir = match target_dir {
        Some(raw) if !raw.trim().is_empty() => PathBuf::from(raw.trim()),
        _ => home.join(".local/bin"),
    };
    let installed = install_folio_cli_in_dir(&dir, &mcp_bin)?;
    Ok(format!("Installed folio CLI to {}", installed.display()))
}

#[tauri::command]
pub fn install_folio_skills(target: String) -> Result<String, String> {
    let home = user_home_dir()?;
    let installed = install_folio_skills_in_home(&home, &target)?;
    Ok(format!("Installed Folio SKILL.md to {}", installed.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_temp_home(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!(
            "folio-mcp-connect-test-{label}-{}-{nanos}",
            std::process::id(),
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn detects_all_9_clients_safely_in_temp_dir() {
        let home = make_temp_home("detect");
        let clients = detect_mcp_clients_in_home(&home, "/opt/bin/folio-mcp");
        assert_eq!(clients.len(), 9);
        assert!(clients.iter().any(|c| c.id == "claude-desktop"));
        assert!(clients.iter().any(|c| c.id == "codex-cli"));
        assert!(clients.iter().any(|c| c.id == "zed"));
        assert!(clients.iter().any(|c| c.id == "generic"));

        let generic = clients.iter().find(|c| c.id == "generic").unwrap();
        assert!(!generic.can_auto_connect);
        assert!(generic.config_snippet.contains("folio-mcp"));

        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn json_merge_backup_and_disconnect_preserve_other_servers_and_secrets() {
        let home = make_temp_home("json-merge");
        let cfg = home.join("Library/Application Support/Claude/claude_desktop_config.json");
        fs::create_dir_all(cfg.parent().unwrap()).unwrap();
        let initial = r#"{
  "theme": "dark",
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_TOKEN": "secret-placeholder-123" }
    }
  }
}
"#;
        fs::write(&cfg, initial).unwrap();

        // Preview does not mutate disk.
        let preview = preview_mcp_config_merge_in_home(
            &home,
            "/usr/local/bin/folio-mcp",
            "claude-desktop",
            Some(&["/docs/report.pdf".to_string()]),
        )
        .unwrap();
        assert!(!preview.will_create_file);
        assert!(!preview.already_connected);
        assert!(preview.after.contains("secret-placeholder-123"));
        assert!(preview.after.contains("FOLIO_MCP_SCOPE_PATHS"));
        assert_eq!(fs::read_to_string(&cfg).unwrap(), initial);

        // Connect creates backup and merges safely.
        let res = connect_mcp_client_in_home(
            &home,
            "/usr/local/bin/folio-mcp",
            "claude-desktop",
            Some(&["/docs/report.pdf".to_string()]),
        )
        .unwrap();
        let backup = PathBuf::from(res.backup_path.expect("backup should be created"));
        assert!(backup.exists());
        assert_eq!(fs::read_to_string(&backup).unwrap(), initial);

        let merged: Value = serde_json::from_str(&fs::read_to_string(&cfg).unwrap()).unwrap();
        assert_eq!(merged["theme"], "dark");
        assert_eq!(merged["mcpServers"]["github"]["env"]["GITHUB_TOKEN"], "secret-placeholder-123");
        assert_eq!(merged["mcpServers"]["folio"]["command"], "/usr/local/bin/folio-mcp");
        assert_eq!(merged["mcpServers"]["folio"]["env"]["FOLIO_MCP_SCOPE_PATHS"], "/docs/report.pdf");

        let status = detect_mcp_clients_in_home(&home, "/usr/local/bin/folio-mcp");
        assert_eq!(status.iter().find(|c| c.id == "claude-desktop").unwrap().status, "connected");

        // Disconnect removes only folio.
        let msg = disconnect_mcp_client_in_home(&home, "claude-desktop").unwrap();
        assert!(msg.contains("Disconnected Folio"));
        let after_disc: Value = serde_json::from_str(&fs::read_to_string(&cfg).unwrap()).unwrap();
        assert_eq!(after_disc["theme"], "dark");
        assert!(after_disc["mcpServers"].get("github").is_some());
        assert!(after_disc["mcpServers"].get("folio").is_none());

        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn json_merge_refuses_to_overwrite_invalid_json() {
        let err = merge_folio_into_json("{ not valid json", "mcpServers", json!({"command": "x"}))
            .unwrap_err();
        assert!(err.contains("Refusing to overwrite"));
    }

    #[test]
    fn vscode_and_zed_use_native_schemas() {
        let home = make_temp_home("schemas");

        let vsc = connect_mcp_client_in_home(&home, "/bin/folio-mcp", "vscode", None).unwrap();
        let vsc_json: Value = serde_json::from_str(&fs::read_to_string(&vsc.config_path).unwrap()).unwrap();
        assert_eq!(vsc_json["servers"]["folio"]["type"], "stdio");
        assert_eq!(vsc_json["servers"]["folio"]["command"], "/bin/folio-mcp");

        let zed = connect_mcp_client_in_home(
            &home,
            "/bin/folio-mcp",
            "zed",
            Some(&["/a.md".into(), "/b.csv".into()]),
        )
        .unwrap();
        let zed_json: Value = serde_json::from_str(&fs::read_to_string(&zed.config_path).unwrap()).unwrap();
        assert_eq!(zed_json["context_servers"]["folio"]["source"], "custom");
        assert_eq!(zed_json["context_servers"]["folio"]["command"]["path"], "/bin/folio-mcp");
        assert_eq!(
            zed_json["context_servers"]["folio"]["command"]["env"]["FOLIO_MCP_SCOPE_PATHS"],
            "/a.md:/b.csv"
        );

        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn codex_toml_merge_backup_and_disconnect_preserve_comments_and_secrets() {
        let home = make_temp_home("codex-toml");
        let cfg = home.join(".codex/config.toml");
        fs::create_dir_all(cfg.parent().unwrap()).unwrap();
        let initial = r#"# User Codex config
model = "gpt-5"

[mcp_servers.anchor]
url = "https://example.com/mcp"
bearer_token_env_var = "ANCHOR_SECRET"

[features]
unified_exec = true
"#;
        fs::write(&cfg, initial).unwrap();

        let res = connect_mcp_client_in_home(
            &home,
            "/Users/test/.local/bin/folio-mcp",
            "codex-cli",
            Some(&["/docs/q1.pdf".into()]),
        )
        .unwrap();
        assert!(res.backup_path.is_some());

        let merged = fs::read_to_string(&cfg).unwrap();
        assert!(merged.contains("# User Codex config"));
        assert!(merged.contains("[mcp_servers.anchor]"));
        assert!(merged.contains("ANCHOR_SECRET"));
        assert!(merged.contains("[features]"));
        assert!(merged.contains("[mcp_servers.folio]"));
        assert!(merged.contains("FOLIO_MCP_SCOPE_PATHS = \"/docs/q1.pdf\""));

        // Re-connecting updates folio in place without duplicating header.
        connect_mcp_client_in_home(&home, "/opt/folio-mcp", "codex-cli", None).unwrap();
        let updated = fs::read_to_string(&cfg).unwrap();
        assert_eq!(updated.matches("[mcp_servers.folio]").count(), 1);
        assert!(updated.contains("command = \"/opt/folio-mcp\""));
        assert!(!updated.contains("FOLIO_MCP_SCOPE_PATHS"));

        // Disconnect removes only folio section.
        disconnect_mcp_client_in_home(&home, "codex-cli").unwrap();
        let after = fs::read_to_string(&cfg).unwrap();
        assert!(!after.contains("[mcp_servers.folio]"));
        assert!(after.contains("# User Codex config"));
        assert!(after.contains("[mcp_servers.anchor]"));
        assert!(after.contains("ANCHOR_SECRET"));
        assert!(after.contains("unified_exec = true"));

        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn install_cli_and_skills_work_in_temp_dir() {
        let home = make_temp_home("cli-skills");
        let bin_dir = home.join(".local/bin");
        let cli_path = install_folio_cli_in_dir(&bin_dir, "/tmp/folio-mcp").unwrap();
        assert!(cli_path.exists());
        let script = fs::read_to_string(&cli_path).unwrap();
        assert!(script.contains("folio open <file>"));
        assert!(script.contains("folio mcp"));
        assert!(script.contains("folio inspect"));
        assert!(script.contains("folio search"));
        assert!(script.contains("folio export"));
        assert!(script.contains("folio convert"));

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = fs::metadata(&cli_path).unwrap().permissions().mode();
            assert_ne!(mode & 0o111, 0, "CLI script must be executable");
        }

        let claude_skill = install_folio_skills_in_home(&home, "claude").unwrap();
        assert!(claude_skill.ends_with(".claude/skills/folio/SKILL.md"));
        assert!(fs::read_to_string(&claude_skill).unwrap().contains("open_document"));

        let codex_skill = install_folio_skills_in_home(&home, "codex").unwrap();
        assert!(codex_skill.ends_with(".codex/skills/folio/SKILL.md"));
        assert!(fs::read_to_string(&codex_skill).unwrap().contains("group-brief"));

        assert!(install_folio_skills_in_home(&home, "unknown").is_err());

        let _ = fs::remove_dir_all(&home);
    }
}
