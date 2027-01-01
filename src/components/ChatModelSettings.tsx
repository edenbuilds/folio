import { useEffect, useRef, useState } from "react";
import { byokAvailable, chatKeychainDelete, chatKeychainSet, chatKeychainStatus, detectOllama } from "../lib/ipc";
import { formatError } from "../lib/format";
import { MacSwitchRow } from "./SettingsDrawer";

export interface ChatModel {
  enabled: boolean;
  custom: boolean;
  endpointUrl: string;
  model: string;
  useKeychain: boolean;
}

export const localModel: ChatModel = {
  enabled: false, custom: false, endpointUrl: "http://127.0.0.1:11434/v1", model: "", useKeychain: false,
};

interface Props {
  config: ChatModel;
  onChange: (model: ChatModel) => void;
  open: boolean;
}

export function ChatModelSettings({ config, onChange, open }: Props) {
  const [available, setAvailable] = useState(false);
  const [ollama, setOllama] = useState<{ available: boolean; models: string[] } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [hasKey, setHasKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { enabled, custom, model, endpointUrl, useKeychain } = config;

  useEffect(() => {
    if (open) void byokAvailable().then(setAvailable).catch(() => setAvailable(false));
  }, [open]);

  useEffect(() => {
    if (!open || !enabled) return;
    let active = true;
    setError("");
    if (custom) {
      void chatKeychainStatus().then(value => {
        if (active) setHasKey(value);
      }).catch(err => { if (active) setError(formatError(err)); });
    } else {
      setOllama(null);
      void detectOllama().then(status => {
        if (!active) return;
        setOllama(status);
        if (!status.models.includes(model)) onChange({ ...config, model: status.models[0] ?? "" });
      }).catch(() => { if (active) setOllama({ available: false, models: [] }); });
    }
    return () => { active = false; };
  }, [open, enabled, custom, refresh]);

  async function updateKey(remove: boolean) {
    setSaving(true);
    setError("");
    try {
      if (remove) await chatKeychainDelete();
      else await chatKeychainSet(input.current?.value ?? "");
      setHasKey(!remove);
      onChange({ ...config, useKeychain: !remove && !!endpointUrl.trim() });
    } catch (err) {
      setError(formatError(err));
    } finally {
      if (input.current) input.current.value = "";
      setSaving(false);
    }
  }

  return (
    <details className="chat-privacy">
      <summary>
        Privacy &amp; Model Settings
        <span className="chat-status">{!enabled ? "Local Index Only (Offline)" : custom ? "Custom endpoint" : "Ollama"}</span>
      </summary>
      <fieldset disabled={saving} className="drawer-section">
        {available ? (
          <MacSwitchRow id="chat-enabled" label="Enable AI Model" checked={enabled}
            onToggle={() => onChange({ ...config, enabled: !enabled, useKeychain: false })} />
        ) : <p className="drawer-hint">This build supports local search only.</p>}
        {!enabled ? (
          <p className="drawer-hint">Questions and excerpts stay on this Mac. Enabling a model checks for local Ollama models.</p>
        ) : (
          <>
            <label className="drawer-row">Provider
              <select className="mac-select" value={custom ? "custom" : "ollama"}
                onChange={e => {
                  const next = e.target.value === "custom";
                  onChange({ ...localModel, enabled: true, custom: next, endpointUrl: next ? "" : localModel.endpointUrl });
                }}>
                <option value="ollama">Ollama (local)</option>
                <option value="custom">OpenAI-compatible</option>
              </select>
            </label>
            {custom ? (
              <>
                <label className="drawer-row stacked">Endpoint URL
                  <input className="mac-search full" type="url" autoComplete="off" spellCheck={false}
                    placeholder="https://example.com/v1" value={endpointUrl}
                    onChange={e => onChange({ ...config, endpointUrl: e.target.value, useKeychain: false })} />
                </label>
                <label className="drawer-row stacked">Model Name
                  <input className="mac-search full" value={model} spellCheck={false}
                    onChange={e => onChange({ ...config, model: e.target.value })} />
                </label>
                {hasKey ? (
                  <>
                    <div className="drawer-row">
                      <span className="chat-status">Stored in Keychain</span>
                      <button type="button" className="mac-btn" onClick={() => void updateKey(true)}>Remove</button>
                    </div>
                    <label className="chat-key-choice">
                      <input type="checkbox" checked={useKeychain} disabled={!endpointUrl.trim()}
                        onChange={e => onChange({ ...config, useKeychain: e.target.checked })} />
                      Use saved key for this endpoint
                    </label>
                  </>
                ) : open && (
                  <div className="drawer-row">
                    <input ref={input} className="mac-search full" type="password" autoComplete="off"
                      aria-label="API Key" placeholder="API Key (optional)" spellCheck={false} />
                    <button className="mac-btn" type="button" onClick={() => void updateKey(false)}>Save to Keychain</button>
                  </div>
                )}
                <p className="drawer-hint">Send shares your question and matching excerpts with this endpoint.</p>
              </>
            ) : (
              <div className="drawer-row">
                {ollama?.models.length ? (
                  <select className="mac-select" aria-label="Ollama model" value={model}
                    onChange={e => onChange({ ...config, model: e.target.value })}>
                    {ollama.models.map(name => <option key={name}>{name}</option>)}
                  </select>
                ) : <span>{!ollama ? "Checking Ollama..." : ollama.available ? "No models installed." : "Ollama is not running."}</span>}
                <button className="mac-btn" type="button" disabled={!ollama}
                  onClick={() => setRefresh(n => n + 1)}>Refresh</button>
              </div>
            )}
            {error && <p role="alert" className="chat-error">{error}</p>}
          </>
        )}
      </fieldset>
    </details>
  );
}
