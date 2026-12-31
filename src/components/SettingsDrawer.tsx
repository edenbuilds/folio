import { listExtensions } from "../extensions/registry";
import {
  DEFAULT_THEME_SETTINGS,
  THEME_PRESETS,
  type TableDensity,
  type ThemeMode,
  type UserThemeSettings,
} from "../themes/presets";
import { CloseIcon, KeyboardIcon, TerminalIcon } from "./Icons";

interface Props {
  open: boolean;
  settings: UserThemeSettings;
  onChange: (next: UserThemeSettings) => void;
  onClose: () => void;
  onCopyStyledHtml: () => void;
  onOpenAi: () => void;
  onOpenShortcuts: () => void;
  canExportHtml: boolean;
}

export function SettingsDrawer({
  open,
  settings,
  onChange,
  onClose,
  onCopyStyledHtml,
  onOpenAi,
  onOpenShortcuts,
  canExportHtml,
}: Props) {
  if (!open) return null;

  const update = <K extends keyof UserThemeSettings>(key: K, val: UserThemeSettings[K]) =>
    onChange({ ...settings, [key]: val });

  const extensions = listExtensions();

  return (
    <aside className="side-drawer" aria-label="Settings">
      <div className="drawer-header">
        <strong>Settings</strong>
        <button
          className="icon-btn"
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          title="Close (Esc)"
        >
          <CloseIcon size={13} />
        </button>
      </div>

      <div className="drawer-body">
        <section className="drawer-section">
          <div className="drawer-label">Appearance</div>
          <div className="segmented-toggle full-width" role="radiogroup" aria-label="Appearance">
            {(["auto", "light", "dark"] as ThemeMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={settings.themeMode === mode}
                className={`segmented-btn ${settings.themeMode === mode ? "active" : ""}`}
                onClick={() => update("themeMode", mode)}
              >
                {mode === "auto" ? "System" : mode === "light" ? "Light" : "Dark"}
              </button>
            ))}
          </div>
          <p className="drawer-hint">
            Follows macOS appearance when set to System. Press Cmd+Shift+D to cycle.
          </p>
        </section>

        <section className="drawer-section">
          <div className="drawer-label">Theme Preset</div>
          <div className="preset-grid">
            {THEME_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`preset-chip ${settings.presetId === preset.id ? "active" : ""}`}
                onClick={() =>
                  onChange({
                    ...settings,
                    presetId: preset.id,
                    fontBody: preset.fontBody,
                    fontMono: preset.fontMono,
                    accentColor: preset.accent,
                  })
                }
              >
                <span
                  className="preset-swatch"
                  style={{ background: preset.canvas, borderColor: preset.accent }}
                />
                <span className="preset-label">{preset.label}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="drawer-section">
          <div className="drawer-label">Reading &amp; Layout</div>
          <label className="drawer-row">
            <span>
              Font Size <strong className="tabular-val">{settings.fontSizePx}px</strong>
            </span>
            <input
              type="range"
              min={12}
              max={24}
              value={settings.fontSizePx}
              onChange={(e) => update("fontSizePx", Number(e.target.value))}
            />
          </label>
          <label className="drawer-row">
            <span>
              Line Height <strong className="tabular-val">{settings.lineHeight.toFixed(2)}</strong>
            </span>
            <input
              type="range"
              min={1.2}
              max={2.1}
              step={0.05}
              value={settings.lineHeight}
              onChange={(e) => update("lineHeight", Number(e.target.value))}
            />
          </label>
          <label className="drawer-row">
            <span>
              Measure <strong className="tabular-val">{settings.measureCh}ch</strong>
            </span>
            <input
              type="range"
              min={52}
              max={105}
              value={settings.measureCh}
              onChange={(e) => update("measureCh", Number(e.target.value))}
            />
          </label>
          <label className="drawer-row">
            <span>Accent Color</span>
            <input
              className="color-input"
              type="color"
              value={settings.accentColor}
              onChange={(e) => update("accentColor", e.target.value)}
            />
          </label>
          <label className="drawer-row">
            <span>Table Density</span>
            <select
              className="mac-select"
              value={settings.tableDensity}
              onChange={(e) => update("tableDensity", e.target.value as TableDensity)}
            >
              <option value="compact">Compact</option>
              <option value="comfortable">Comfortable</option>
              <option value="spacious">Spacious</option>
            </select>
          </label>
        </section>

        <section className="drawer-section">
          <div className="drawer-label">Tools &amp; Help</div>
          <div className="drawer-link-list">
            <button
              className="drawer-link-row"
              type="button"
              onClick={() => {
                onClose();
                onOpenAi();
              }}
            >
              <span className="drawer-link-left">
                <TerminalIcon size={14} />
                <span>AI Assistant (BYOK)</span>
              </span>
              <kbd className="kbd-pill">Cmd+J</kbd>
            </button>
            <button
              className="drawer-link-row"
              type="button"
              onClick={() => {
                onClose();
                onOpenShortcuts();
              }}
            >
              <span className="drawer-link-left">
                <KeyboardIcon size={14} />
                <span>Keyboard Shortcuts</span>
              </span>
              <kbd className="kbd-pill">Cmd+/</kbd>
            </button>
          </div>
          <p className="drawer-hint">
            BYOK assistant connects only when you click Run. API keys are stored in macOS Keychain.
          </p>
        </section>

        <section className="drawer-section">
          <div className="drawer-label">Scoped Custom CSS</div>
          <textarea
            className="drawer-code"
            rows={4}
            placeholder="p { margin-bottom: 1.1em; }&#10;h1 { letter-spacing: -0.03em; }"
            value={settings.customCss}
            onChange={(e) => update("customCss", e.target.value)}
          />
          <p className="drawer-hint">
            Scoped inside document content. Remote URLs and @import rules are stripped.
          </p>
        </section>

        <section className="drawer-section">
          <div className="drawer-label">Export &amp; Print</div>
          <div className="drawer-actions">
            <button
              className="mac-btn"
              type="button"
              disabled={!canExportHtml}
              onClick={onCopyStyledHtml}
            >
              Copy HTML
            </button>
            <button className="mac-btn" type="button" onClick={() => window.print()}>
              Print / PDF
            </button>
            <button
              className="mac-btn"
              type="button"
              onClick={() => onChange(DEFAULT_THEME_SETTINGS)}
            >
              Reset
            </button>
          </div>
        </section>

        <section className="drawer-section">
          <div className="drawer-label">Extensions ({extensions.length})</div>
          {extensions.map((ext) => (
            <div className="ext-row" key={ext.id}>
              <strong>{ext.name}</strong>
              <span>{ext.description}</span>
            </div>
          ))}
        </section>
      </div>
    </aside>
  );
}
