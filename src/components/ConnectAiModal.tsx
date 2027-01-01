import { useCallback, useEffect, useMemo, useState } from "react";
import { copyTextToClipboard } from "../lib/clipboard";
import {
  connectMcpClient,
  detectMcpClients,
  disconnectMcpClient,
  installFolioCli,
  installFolioSkills,
  previewMcpConfigMerge,
  type McpClientStatus,
  type McpMergePreview,
} from "../lib/ipc";
import { Stepper, type StepItem } from "./FolioMotionKit";
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  PlugIcon,
  ShieldIcon,
  TerminalIcon,
} from "./Icons";

export type ConnectAiScopeMode = "all" | "file" | "group";

export interface ConnectAiGroupScope {
  name: string;
  paths: string[];
}

interface Props {
  open: boolean;
  onClose: () => void;
  activeFileName?: string | null;
  activeFilePath?: string | null;
  groupScope?: ConnectAiGroupScope | null;
  initialScopeMode?: ConnectAiScopeMode;
  onOpenChat?: () => void;
  onNotify: (message: string) => void;
}

type ModalTab = "clients" | "catalog" | "cli";

const MCP_TOOLS = [
  { name: "open_document", params: "path", desc: "Inspect metadata, heading outline, sheets, slides, or archive entries." },
  { name: "read_document", params: "path, heading_id?, max_chars?, sheet_index?, offset?, limit?, filter?", desc: "Read bounded text sections or tabular row pages." },
  { name: "search_documents", params: "path, query, max_matches?", desc: "Search text across Markdown, DOCX, PDF, JSON, PPTX, sheets, or ZIP entries." },
  { name: "inspect_pdf", params: "path", desc: "Classify text-based vs scanned PDF, count OCR pages, extract tables and Markdown." },
  { name: "list_zip", params: "path", desc: "List entries inside a local ZIP archive with zip-slip validation." },
  { name: "export_document", params: "path, format?, theme_id?", desc: "Export to sanitized HTML, plain text, Markdown, CSV, or JSON summary." },
  { name: "export_zip", params: "paths, output_path", desc: "Bundle one or more local files into a new ZIP archive." },
  { name: "list_annotations", params: "path", desc: "Read saved Folio sidecar annotations if present." },
  { name: "list_group_files", params: "paths", desc: "Summarize metadata and readiness across a workspace group." },
] as const;

const MCP_PROMPTS = [
  { name: "summarize-doc", args: "path", desc: "Executive summary with key facts, headings, and citations." },
  { name: "extract-tables-json", args: "path", desc: "Extract tabular data into normalized JSON objects." },
  { name: "compare-docs", args: "path_a, path_b", desc: "Structured diff of claims, metrics, and structure." },
  { name: "fill-and-sign-pdf", args: "path", desc: "Checklist to inspect fields and prepare for Folio E-Sign." },
  { name: "redact-pii", args: "path", desc: "Scan for emails, phones, SSNs, cards, and IPv4 before sharing." },
  { name: "convert-format", args: "path, target_format", desc: "Convert cleanly between Markdown, HTML, CSV, JSON, YAML, or XLSX." },
  { name: "group-brief", args: "paths", desc: "Unified brief across all files in a workspace group." },
] as const;

const FALLBACK_CLIENTS: McpClientStatus[] = [
  {
    id: "claude-desktop",
    name: "Claude Desktop",
    description: "Anthropic desktop app via mcpServers JSON config.",
    configPath: "~/Library/Application Support/Claude/claude_desktop_config.json",
    configFormat: "json",
    status: "not_installed",
    canAutoConnect: true,
    cliCommand: "~/.local/bin/folio-mcp",
    configSnippet: JSON.stringify({ mcpServers: { folio: { command: "~/.local/bin/folio-mcp", args: [] } } }, null, 2),
    note: null,
  },
  {
    id: "claude-code",
    name: "Claude Code",
    description: "Anthropic terminal agent via ~/.claude.json or CLI.",
    configPath: "~/.claude.json",
    configFormat: "json",
    status: "not_installed",
    canAutoConnect: true,
    cliCommand: "claude mcp add folio -- ~/.local/bin/folio-mcp",
    configSnippet: JSON.stringify({ mcpServers: { folio: { command: "~/.local/bin/folio-mcp", args: [] } } }, null, 2),
    note: null,
  },
  {
    id: "cursor",
    name: "Cursor",
    description: "AI code editor via global ~/.cursor/mcp.json.",
    configPath: "~/.cursor/mcp.json",
    configFormat: "json",
    status: "not_installed",
    canAutoConnect: true,
    cliCommand: "~/.local/bin/folio-mcp",
    configSnippet: JSON.stringify({ mcpServers: { folio: { command: "~/.local/bin/folio-mcp", args: [] } } }, null, 2),
    note: null,
  },
  {
    id: "codex-cli",
    name: "Codex CLI",
    description: "OpenAI Codex agent via ~/.codex/config.toml.",
    configPath: "~/.codex/config.toml",
    configFormat: "toml",
    status: "not_installed",
    canAutoConnect: true,
    cliCommand: "codex mcp add folio -- ~/.local/bin/folio-mcp",
    configSnippet: '[mcp_servers.folio]\ncommand = "~/.local/bin/folio-mcp"\nargs = []\n',
    note: null,
  },
  {
    id: "vscode",
    name: "VS Code / Copilot",
    description: "GitHub Copilot MCP config (stdio transport).",
    configPath: "~/Library/Application Support/Code/User/mcp.json",
    configFormat: "json",
    status: "not_installed",
    canAutoConnect: true,
    cliCommand: "~/.local/bin/folio-mcp",
    configSnippet: JSON.stringify({ servers: { folio: { type: "stdio", command: "~/.local/bin/folio-mcp", args: [] } } }, null, 2),
    note: null,
  },
  {
    id: "windsurf",
    name: "Windsurf",
    description: "Codeium Windsurf IDE via mcp_config.json.",
    configPath: "~/.codeium/windsurf/mcp_config.json",
    configFormat: "json",
    status: "not_installed",
    canAutoConnect: true,
    cliCommand: "~/.local/bin/folio-mcp",
    configSnippet: JSON.stringify({ mcpServers: { folio: { command: "~/.local/bin/folio-mcp", args: [] } } }, null, 2),
    note: null,
  },
  {
    id: "zed",
    name: "Zed",
    description: "Zed editor context_servers in settings.json.",
    configPath: "~/.config/zed/settings.json",
    configFormat: "json",
    status: "not_installed",
    canAutoConnect: true,
    cliCommand: "~/.local/bin/folio-mcp",
    configSnippet: JSON.stringify({ context_servers: { folio: { source: "custom", command: { path: "~/.local/bin/folio-mcp", args: [] } } } }, null, 2),
    note: null,
  },
  {
    id: "chatgpt-desktop",
    name: "ChatGPT Desktop",
    description: "OpenAI macOS app MCP config or manual connector setup.",
    configPath: "~/Library/Application Support/com.openai.chat/mcp.json",
    configFormat: "json",
    status: "not_installed",
    canAutoConnect: true,
    cliCommand: "~/.local/bin/folio-mcp",
    configSnippet: JSON.stringify({ mcpServers: { folio: { command: "~/.local/bin/folio-mcp", args: [] } } }, null, 2),
    note: "If your ChatGPT Desktop build uses remote connectors only, copy the JSON snippet or use Codex CLI locally.",
  },
  {
    id: "generic",
    name: "Generic MCP Client",
    description: "Standard stdio JSON configuration for any MCP host.",
    configPath: null,
    configFormat: "snippet",
    status: "detected",
    canAutoConnect: false,
    cliCommand: "~/.local/bin/folio-mcp",
    configSnippet: JSON.stringify({ mcpServers: { folio: { command: "~/.local/bin/folio-mcp", args: [] } } }, null, 2),
    note: "Paste this snippet into any MCP-compatible client that supports stdio servers.",
  },
];

const copyToClipboard = copyTextToClipboard;

function statusChipLabel(status: string): string {
  if (status === "connected") return "Connected";
  if (status === "detected") return "Detected";
  return "Ready";
}

function formatShortPath(p: string | null): string {
  if (!p) return "Copy snippet";
  return p.replace(/^\/Users\/[^/]+/, "~");
}

function applyScopeToCli(cmd: string, clientId: string, scopePaths: string[]): string {
  if (scopePaths.length === 0) return cmd;
  const joined = scopePaths.join(":");
  if (cmd.includes("FOLIO_MCP_SCOPE_PATHS")) return cmd;
  if (clientId === "claude-code") {
    return cmd.replace("claude mcp add folio -- ", `claude mcp add folio -e FOLIO_MCP_SCOPE_PATHS='${joined}' -- `);
  }
  if (clientId === "codex-cli") {
    return cmd.replace("codex mcp add folio -- ", `codex mcp add folio --env FOLIO_MCP_SCOPE_PATHS='${joined}' -- `);
  }
  return `FOLIO_MCP_SCOPE_PATHS='${joined}' ${cmd}`;
}

export function ConnectAiModal({
  open,
  onClose,
  activeFileName,
  activeFilePath,
  groupScope,
  initialScopeMode,
  onOpenChat,
  onNotify,
}: Props) {
  const [tab, setTab] = useState<ModalTab>("clients");
  const [clients, setClients] = useState<McpClientStatus[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [scopeMode, setScopeMode] = useState<ConnectAiScopeMode>("file");
  const [exportDir, setExportDir] = useState<string>("");
  const [preview, setPreview] = useState<McpMergePreview | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [cliResult, setCliResult] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState(1);

  const scopePaths = useMemo<string[]>(() => {
    if (scopeMode === "file" && activeFilePath) return [activeFilePath];
    if (scopeMode === "group" && groupScope && groupScope.paths.length > 0) {
      return groupScope.paths;
    }
    return [];
  }, [scopeMode, activeFilePath, groupScope]);

  const copyPrompt = useMemo(() => {
    if (scopeMode === "group" && groupScope && groupScope.paths.length > 0) {
      return `Use folio to review the "${groupScope.name}" group (${groupScope.paths.length} files) and write a concise brief with citations.`;
    }
    if (activeFileName) {
      return `Use folio to read "${activeFileName}" and summarize the key points with citations.`;
    }
    return "Use folio to list and inspect my scoped local documents.";
  }, [scopeMode, groupScope, activeFileName]);

  const refreshClients = useCallback(async () => {
    setLoading(true);
    try {
      const detected = await detectMcpClients();
      setClients(detected);
    } catch {
      setClients(FALLBACK_CLIENTS);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setTab("clients");
    setPreview(null);
    setStatusMessage(null);
    if (initialScopeMode === "group" && groupScope && groupScope.paths.length > 0) {
      setScopeMode("group");
    } else if (activeFilePath) {
      setScopeMode("file");
    } else if (groupScope && groupScope.paths.length > 0) {
      setScopeMode("group");
    } else {
      setScopeMode("all");
    }
    void refreshClients();
  }, [open, initialScopeMode, groupScope, activeFilePath, refreshClients]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (preview) setPreview(null);
        else onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, preview, onClose]);

  if (!open) return null;

  const flashCopied = (key: string, label: string) => {
    setCopiedKey(key);
    onNotify(label);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1200);
  };

  const handleCopy = async (key: string, value: string, label: string) => {
    try {
      await copyToClipboard(value);
      flashCopied(key, label);
    } catch {
      onNotify("Could not copy to clipboard.");
    }
  };

  const handlePreview = async (client: McpClientStatus) => {
    if (scopePaths.length === 0) {
      setStatusMessage("No files are approved for AI access. Open a file or choose a group first.");
      return;
    }
    setBusyId(client.id);
    setStatusMessage(null);
    try {
      const next = await previewMcpConfigMerge(client.id, scopePaths, exportDir || null);
      setPreview(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMessage(msg);
      onNotify("Could not generate config preview.");
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmConnect = async () => {
    if (!preview) return;
    if (scopePaths.length === 0) {
      setStatusMessage("Select at least one file before applying.");
      return;
    }
    setBusyId(preview.clientId);
    setStatusMessage(null);
    try {
      const res = await connectMcpClient(preview.clientId, scopePaths, exportDir || null);
      const backupNote = res.backupPath
        ? ` Backup: ${formatShortPath(res.backupPath)}.`
        : "";
      const pathNote = ` Wrote ${formatShortPath(res.configPath)}.`;
      const restartNote = res.restartHint ? ` ${res.restartHint}` : "";
      setStatusMessage(`${res.message}${pathNote}${backupNote}${restartNote}`);
      onNotify(res.restartHint ? `${res.message} ${res.restartHint}` : res.message);
      setPreview(null);
      await refreshClients();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMessage(msg);
      onNotify("Could not connect MCP client.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnect = async (client: McpClientStatus) => {
    setBusyId(client.id);
    setStatusMessage(null);
    try {
      const msg = await disconnectMcpClient(client.id);
      setStatusMessage(msg);
      onNotify(msg);
      if (preview?.clientId === client.id) setPreview(null);
      await refreshClients();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMessage(msg);
      onNotify("Could not disconnect MCP client.");
    } finally {
      setBusyId(null);
    }
  };

  const handleInstallCli = async () => {
    setBusyId("install-cli");
    setCliResult(null);
    try {
      const msg = await installFolioCli();
      setCliResult(msg);
      onNotify(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCliResult(msg);
      onNotify("Could not install folio CLI.");
    } finally {
      setBusyId(null);
    }
  };

  const handleInstallSkill = async (target: "claude" | "codex") => {
    setBusyId(`install-skill-${target}`);
    setCliResult(null);
    try {
      const msg = await installFolioSkills(target);
      setCliResult(msg);
      onNotify(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setCliResult(msg);
      onNotify(`Could not install ${target} skill.`);
    } finally {
      setBusyId(null);
    }
  };

  const connectedCount = clients.filter((c) => c.status === "connected").length;
  const connectSteps: StepItem[] = [
    { id: "scope", label: "Choose Scope", description: "All, file, or group" },
    { id: "connect", label: "Connect Client", description: `${clients.length || 9} local MCP hosts` },
    { id: "verify", label: "Verify & Skills", description: "CLI & SKILL.md pack" },
  ];

  const handleStepChange = (idx: number) => {
    setActiveStep(idx);
    if (idx === 2) {
      setTab("cli");
    } else {
      setTab("clients");
    }
  };

  return (
    <div
      className="modal-backdrop mcp-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Connect to AI"
      onClick={onClose}
    >
      <div className="modal-card mcp-modal" onClick={(e) => e.stopPropagation()}>
        <div className="mcp-modal-header">
          <div className="mcp-modal-title-group">
            <span className="mcp-modal-badge" aria-hidden="true">
              <PlugIcon size={16} />
            </span>
            <div>
              <h2>Connect to AI</h2>
              <p className="mcp-modal-subtitle">
                Local stdio MCP server, CLI wrapper, and reusable skills. {connectedCount} connected.
              </p>
            </div>
          </div>
          <div className="mcp-modal-header-actions">
            {onOpenChat && (
              <button
                type="button"
                className="mac-btn"
                onClick={() => {
                  onClose();
                  onOpenChat();
                }}
              >
                Open Document Chat
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              aria-label="Close Connect to AI"
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        <Stepper
          ariaLabel="Connect to AI workflow steps"
          activeIndex={activeStep}
          onStepChange={handleStepChange}
          compact
          steps={connectSteps}
        />

        <div className="mcp-tab-bar" role="tablist" aria-label="Connect to AI sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "clients"}
            className={`mcp-tab-btn ${tab === "clients" ? "is-active" : ""}`}
            onClick={() => {
              setTab("clients");
              setActiveStep((s) => (s === 2 ? 1 : s));
            }}
          >
            Clients ({clients.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "catalog"}
            className={`mcp-tab-btn ${tab === "catalog" ? "is-active" : ""}`}
            onClick={() => setTab("catalog")}
          >
            Tools &amp; Prompts ({MCP_TOOLS.length + MCP_PROMPTS.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "cli"}
            className={`mcp-tab-btn ${tab === "cli" ? "is-active" : ""}`}
            onClick={() => {
              setTab("cli");
              setActiveStep(2);
            }}
          >
            CLI &amp; Skills
          </button>
        </div>

        <div className="mcp-modal-body">
          {statusMessage && (
            <div className="mcp-status-banner" role="status">
              <ShieldIcon />
              <span>{statusMessage}</span>
            </div>
          )}

          {tab === "clients" && (
            <>
              <div className={`mcp-scope-bar ${activeStep === 0 ? "is-step-highlight" : ""}`}>
                <div className="mcp-scope-group" role="radiogroup" aria-label="MCP file scope">
                  <span className="mcp-scope-label">Scope</span>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={scopeMode === "all"}
                    className={`mcp-scope-chip ${scopeMode === "all" ? "is-active" : ""}`}
                    onClick={() => {
                      setScopeMode("all");
                      setPreview(null);
                    }}
                  >
                    None (deny all)
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={scopeMode === "file"}
                    disabled={!activeFilePath}
                    className={`mcp-scope-chip ${scopeMode === "file" ? "is-active" : ""}`}
                    onClick={() => {
                      setScopeMode("file");
                      setPreview(null);
                    }}
                  >
                    {activeFileName ? `File: ${activeFileName}` : "Current file"}
                  </button>
                  {groupScope && groupScope.paths.length > 0 && (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={scopeMode === "group"}
                      className={`mcp-scope-chip ${scopeMode === "group" ? "is-active" : ""}`}
                      onClick={() => {
                        setScopeMode("group");
                        setPreview(null);
                      }}
                    >
                      Group: {groupScope.name} ({groupScope.paths.length})
                    </button>
                  )}
                </div>
                <div className="mcp-prompt-pill">
                  <code title={copyPrompt}>{copyPrompt}</code>
                  <button
                    type="button"
                    className="mcp-inline-btn"
                    onClick={() => void handleCopy("prompt", copyPrompt, "Copied starter prompt.")}
                  >
                    {copiedKey === "prompt" ? <CheckIcon /> : <CopyIcon />}
                    <span>{copiedKey === "prompt" ? "Copied" : "Copy prompt"}</span>
                  </button>
                </div>
                <label className="mcp-export-dir-row" style={{ display: "flex", gap: 8, alignItems: "center", width: "100%", fontSize: 12 }}>
                  <span className="mcp-scope-label">Export Dir</span>
                  <input
                    type="text"
                    value={exportDir}
                    onChange={(e) => {
                      setExportDir(e.target.value);
                      setPreview(null);
                    }}
                    placeholder="Default: ~/Library/Application Support/Folio/exports/<client>"
                    aria-label="Approved export directory for export_zip"
                    style={{ flex: 1, padding: "4px 8px", borderRadius: 6, border: "1px solid var(--border)" }}
                  />
                </label>
                {scopePaths.length === 0 && (
                  <p className="mcp-client-note" style={{ margin: 0 }}>
                    Access is denied by default when no files are selected. Open a document or group to approve specific files.
                  </p>
                )}
              </div>

              {preview && (
                <div className="mcp-diff-card" aria-label="Config merge preview">
                  <div className="mcp-diff-header">
                    <div>
                      <strong>
                        Review change for {preview.clientName}
                      </strong>
                      <span className="mcp-diff-path">
                        {preview.configPath ? formatShortPath(preview.configPath) : "Manual snippet"}
                        {preview.willCreateFile ? " (will create new file)" : " (creates .folio-backup first)"}
                      </span>
                    </div>
                    <div className="mcp-diff-actions">
                      <button
                        type="button"
                        className="mac-btn"
                        onClick={() => setPreview(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="mac-btn primary"
                        disabled={busyId === preview.clientId}
                        onClick={() => void handleConfirmConnect()}
                      >
                        {busyId === preview.clientId ? "Applying..." : "Apply Safe Merge"}
                      </button>
                    </div>
                  </div>
                  <p className="mcp-diff-note">
                    Only the <code>folio</code> entry is added or updated. Existing servers and secrets remain untouched.
                  </p>
                  <div className="mcp-diff-grid">
                    <div className="mcp-diff-pane">
                      <div className="mcp-diff-pane-title">Before</div>
                      <pre>{preview.before || "(file does not exist yet)"}</pre>
                    </div>
                    <div className="mcp-diff-pane is-after">
                      <div className="mcp-diff-pane-title">After</div>
                      <pre>{preview.after}</pre>
                    </div>
                  </div>
                </div>
              )}

              {loading && clients.length === 0 ? (
                <div className="mcp-empty">Detecting installed AI clients...</div>
              ) : (
                <div className="mcp-client-grid">
                  {clients.map((client) => {
                    const cliText = applyScopeToCli(client.cliCommand, client.id, scopePaths);
                    const isConnected = client.status === "connected";
                    return (
                      <article
                        key={client.id}
                        className={`mcp-client-card ${isConnected ? "is-connected" : ""}`}
                      >
                        <div className="mcp-client-top">
                          <div className="mcp-client-name-row">
                            <strong>{client.name}</strong>
                            <span className={`mcp-status-chip is-${client.status}`}>
                              {statusChipLabel(client.status)}
                            </span>
                          </div>
                          <p className="mcp-client-desc">{client.description}</p>
                          <div className="mcp-client-path" title={client.configPath ?? undefined}>
                            {formatShortPath(client.configPath)}
                          </div>
                        </div>

                        {client.note && <p className="mcp-client-note">{client.note}</p>}

                        <div className="mcp-client-actions">
                          {client.canAutoConnect && (
                            <button
                              type="button"
                              className="mcp-btn-primary"
                              disabled={busyId === client.id || scopePaths.length === 0}
                              title={scopePaths.length === 0 ? "Approve at least one file before connecting" : undefined}
                              onClick={() => void handlePreview(client)}
                            >
                              {isConnected ? "Update Scope" : `Add to ${client.name.split(" ")[0]}`}
                            </button>
                          )}
                          {isConnected && client.canAutoConnect && (
                            <button
                              type="button"
                              className="mcp-btn-ghost"
                              disabled={busyId === client.id}
                              onClick={() => void handleDisconnect(client)}
                            >
                              Disconnect
                            </button>
                          )}
                          <button
                            type="button"
                            className="mcp-btn-ghost"
                            onClick={() =>
                              void handleCopy(
                                `cfg-${client.id}`,
                                client.configSnippet,
                                `Copied ${client.name} config.`
                              )
                            }
                          >
                            {copiedKey === `cfg-${client.id}` ? <CheckIcon /> : <CopyIcon />}
                            <span>Config</span>
                          </button>
                          <button
                            type="button"
                            className="mcp-btn-ghost"
                            onClick={() =>
                              void handleCopy(
                                `cli-${client.id}`,
                                cliText,
                                `Copied ${client.name} CLI command.`
                              )
                            }
                          >
                            {copiedKey === `cli-${client.id}` ? <CheckIcon /> : <TerminalIcon />}
                            <span>CLI</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {tab === "catalog" && (
            <div className="mcp-catalog-grid">
              <section className="mcp-catalog-section">
                <h3>MCP Tools ({MCP_TOOLS.length})</h3>
                <div className="mcp-catalog-list">
                  {MCP_TOOLS.map((tool) => (
                    <div key={tool.name} className="mcp-catalog-row">
                      <div className="mcp-catalog-head">
                        <code>{tool.name}</code>
                        <span className="mcp-catalog-args">{tool.params}</span>
                      </div>
                      <p>{tool.desc}</p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="mcp-catalog-section">
                <h3>Preloaded Prompts ({MCP_PROMPTS.length})</h3>
                <div className="mcp-catalog-list">
                  {MCP_PROMPTS.map((p) => (
                    <div key={p.name} className="mcp-catalog-row">
                      <div className="mcp-catalog-head">
                        <code>{p.name}</code>
                        <span className="mcp-catalog-args">{p.args}</span>
                      </div>
                      <p>{p.desc}</p>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {tab === "cli" && (
            <div className="mcp-cli-pane">
              {cliResult && (
                <div className="mcp-status-banner" role="status">
                  <CheckIcon />
                  <span>{cliResult}</span>
                </div>
              )}

              <section className="mcp-cli-card">
                <div className="mcp-cli-card-head">
                  <div>
                    <h3>folio CLI Wrapper</h3>
                    <p>Installs an executable script to <code>~/.local/bin/folio</code> backed by <code>folio-mcp</code>.</p>
                  </div>
                  <button
                    type="button"
                    className="mcp-btn-primary"
                    disabled={busyId === "install-cli"}
                    onClick={() => void handleInstallCli()}
                  >
                    {busyId === "install-cli" ? "Installing..." : "Install folio CLI"}
                  </button>
                </div>
                <pre className="mcp-code-block">{`folio open /path/to/report.pdf
folio mcp
folio inspect /path/to/report.pdf
folio search /path/to/spec.md "security"
folio export /path/to/spec.md html
folio convert /path/to/data.csv json`}</pre>
              </section>

              <section className="mcp-cli-card">
                <div className="mcp-cli-card-head">
                  <div>
                    <h3>Skills Pack</h3>
                    <p>Installs Folio&apos;s bundled <code>SKILL.md</code> playbook so agents follow scoped, local-first habits.</p>
                  </div>
                  <div className="mcp-cli-btn-row">
                    <button
                      type="button"
                      className="mcp-btn-primary"
                      disabled={busyId === "install-skill-claude"}
                      onClick={() => void handleInstallSkill("claude")}
                    >
                      Install for Claude
                    </button>
                    <button
                      type="button"
                      className="mcp-btn-ghost"
                      disabled={busyId === "install-skill-codex"}
                      onClick={() => void handleInstallSkill("codex")}
                    >
                      Install for Codex
                    </button>
                  </div>
                </div>
                <div className="mcp-skill-paths">
                  <span>Claude: <code>~/.claude/skills/folio/SKILL.md</code></span>
                  <span>Codex: <code>~/.codex/skills/folio/SKILL.md</code></span>
                </div>
              </section>

              <section className="mcp-cli-card">
                <h3>Declarative Plugins &amp; Privacy</h3>
                <p>
                  Optional local prompt manifests live in <code>~/.config/folio/plugins/*.json</code> (schema in <code>docs/MCP_PLUGINS.md</code>). Folio never downloads or executes code from plugins. All parsing runs locally on your Mac.
                </p>
              </section>
            </div>
          )}
        </div>

        <div className="mcp-modal-footer">
          <span className="mcp-footer-note">
            All MCP operations run locally via stdio. Config writes always create a timestamped <code>.folio-backup</code>.
          </span>
          <button type="button" className="mac-btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
