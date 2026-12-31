import { useEffect, useState } from "react";
import { byokAvailable, byokComplete, byokDeleteKey, byokHasKey, byokSetKey } from "../lib/ipc";

interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
  needsKey: boolean;
}

const PROVIDERS: ProviderPreset[] = [
  {
    id: "ollama",
    label: "Ollama (Local)",
    baseUrl: "http://localhost:11434/v1",
    defaultModel: "qwen2.5:7b",
    needsKey: false,
  },
  {
    id: "mlx",
    label: "MLX Server (Local)",
    baseUrl: "http://127.0.0.1:8080/v1",
    defaultModel: "default",
    needsKey: false,
  },
  {
    id: "openai",
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    needsKey: true,
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "anthropic/claude-3.5-sonnet",
    needsKey: true,
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    needsKey: true,
  },
];

interface Props {
  open: boolean;
  onClose: () => void;
  getContextText: () => string;
}

export function AiDrawer({ open, onClose, getContextText }: Props) {
  const [available, setAvailable] = useState(false);
  const [providerId, setProviderId] = useState("ollama");
  const [baseUrl, setBaseUrl] = useState(PROVIDERS[0].baseUrl);
  const [model, setModel] = useState(PROVIDERS[0].defaultModel);
  const [keyInput, setKeyInput] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [prompt, setPrompt] = useState("Summarize the key points clearly.");
  const [contextPreview, setContextPreview] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    void byokAvailable()
      .then(setAvailable)
      .catch(() => setAvailable(false));
    setContextPreview(getContextText().slice(0, 12_000));
  }, [open, getContextText]);

  useEffect(() => {
    if (!open || !available) return;
    void byokHasKey(providerId)
      .then(setHasKey)
      .catch(() => setHasKey(false));
  }, [open, available, providerId]);

  const preset = PROVIDERS.find((p) => p.id === providerId) ?? PROVIDERS[0];

  const handleSaveKey = async () => {
    setError(null);
    try {
      await byokSetKey(providerId, keyInput);
      setKeyInput("");
      setHasKey(true);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleDeleteKey = async () => {
    setError(null);
    try {
      await byokDeleteKey(providerId);
      setHasKey(false);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleRun = async () => {
    setError(null);
    setBusy(true);
    setAnswer("");
    try {
      const res = await byokComplete({
        provider: providerId,
        baseUrl,
        model,
        prompt,
        context: contextPreview,
      });
      setAnswer(res.text);
    } catch (err) {
      const msg =
        typeof err === "object" && err !== null && "message" in err
          ? String((err as { message: unknown }).message)
          : String(err);
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className={`drawer-scrim ${open ? "is-open" : ""}`}
        aria-hidden="true"
        onClick={onClose}
      />
      <aside
        className={`side-drawer ${open ? "is-open" : ""}`}
        aria-label="BYOK Assistant"
        aria-hidden={!open}
        inert={!open}
      >
      <div className="drawer-header">
        <strong>AI Assistant (BYOK)</strong>
        <button className="mac-btn" type="button" onClick={onClose} aria-label="Close AI Assistant" title="Close (Esc)">
          Done
        </button>
      </div>

      <div className="drawer-body">
        {!available && (
          <div className="viewer-inline-error">
            BYOK is compiled out of this offline build (`--features mas`). Build with `--features oss` or `--features byok` to enable local/BYOK assistants.
          </div>
        )}

        <section className="drawer-section">
          <label className="drawer-row">
            <span>Provider</span>
            <select
              className="mac-select"
              value={providerId}
              onChange={(e) => {
                const next = PROVIDERS.find((p) => p.id === e.target.value) ?? PROVIDERS[0];
                setProviderId(next.id);
                setBaseUrl(next.baseUrl);
                setModel(next.defaultModel);
              }}
            >
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          <label className="drawer-row stacked">
            <span>Endpoint URL</span>
            <input
              className="mac-search full"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          </label>
          <label className="drawer-row stacked">
            <span>Model</span>
            <input
              className="mac-search full"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            />
          </label>
          {preset.needsKey && (
            <div className="drawer-row stacked">
              <span>API Key (macOS Keychain: {hasKey ? "saved" : "not set"})</span>
              <div className="drawer-actions">
                <input
                  className="mac-search"
                  type="password"
                  placeholder="sk-..."
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                />
                <button className="mac-btn" type="button" disabled={!available || !keyInput} onClick={() => void handleSaveKey()}>
                  Save
                </button>
                {hasKey && (
                  <button className="mac-btn" type="button" onClick={() => void handleDeleteKey()}>
                    Clear
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="drawer-section">
          <div className="drawer-label">
            Context Preview ({contextPreview.length.toLocaleString()} chars)
          </div>
          <textarea
            className="drawer-code"
            rows={4}
            value={contextPreview}
            onChange={(e) => setContextPreview(e.target.value)}
          />
          <p className="drawer-hint">
            Only this preview text is sent on Run. Nothing leaves your Mac automatically.
          </p>
        </section>

        <section className="drawer-section">
          <div className="drawer-label">Prompt</div>
          <textarea
            className="drawer-code"
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
          <div className="drawer-actions">
            <button
              className="mac-btn primary"
              type="button"
              disabled={!available || busy || !contextPreview.trim()}
              onClick={() => void handleRun()}
            >
              {busy ? "Running..." : "Run"}
            </button>
            <button
              className="mac-btn"
              type="button"
              onClick={() => setContextPreview(getContextText().slice(0, 12_000))}
            >
              Refresh Selection
            </button>
          </div>
        </section>

        {error && <div className="viewer-inline-error">{error}</div>}
        {answer && (
          <section className="drawer-section">
            <div className="drawer-label">Response</div>
            <div className="ai-answer">{answer}</div>
          </section>
        )}
      </div>
    </aside>
    </>
  );
}
