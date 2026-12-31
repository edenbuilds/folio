import { listExtensions } from "../extensions/registry";
import {
  DEFAULT_THEME_SETTINGS,
  THEME_PRESETS,
  type TableDensity,
  type ThemeMode,
  type UserThemeSettings,
} from "../themes/presets";

interface Props {
  open: boolean;
  settings: UserThemeSettings;
  onChange: (next: UserThemeSettings) => void;
  onClose: () => void;
  onCopyStyledHtml: () => void;
  canExportHtml: boolean;
}

export function SettingsDrawer({
  open,
  settings,
  onChange,
  onClose,
  onCopyStyledHtml,
  canExportHtml,
}: Props) {
  if (!open) return null;

  const update = <K extends keyof UserThemeSettings>(key: K, val: UserThemeSettings[K]) =>
    onChange({ ...settings, [key]: val });

  const extensions = listExtensions();

  return (
    <aside className="side-drawer" aria-label="Customization Settings">
      <div className="drawer-header">
        <strong>Customize</strong>
        <button className="mac-btn" type="button" onClick={onClose}>
          Done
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
                className={`mac-btn pill-tool flex-1 ${settings.themeMode === mode ? "active" : ""}`}
                onClick={() => update("themeMode", mode)}
              >
                {mode === "auto" ? "System" : mode === "light" ? "Light" : "Dark"}
              </button>
            ))}
          </div>
          <p className="drawer-hint">
            Follows macOS Light or Dark appearance automatically when set to System. Press Cmd+Shift+D to cycle.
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
                {preset.label}
              </button>
            ))}
          </div>
        </section>

        <section className="drawer-section">
          <label className="drawer-row">
            <span>Font Size ({settings.fontSizePx}px)</span>
            <input
              type="range"
              min={12}
              max={24}
              value={settings.fontSizePx}
              onChange={(e) => update("fontSizePx", Number(e.target.value))}
            />
          </label>
          <label className="drawer-row">
            <span>Line Height ({settings.lineHeight.toFixed(2)})</span>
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
            <span>Reading Width ({settings.measureCh}ch)</span>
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
          <div className="drawer-label">Scoped Custom CSS</div>
          <textarea
            className="drawer-code"
            rows={5}
            placeholder="p { margin-bottom: 1.1em; }&#10;h1 { letter-spacing: -0.03em; }"
            value={settings.customCss}
            onChange={(e) => update("customCss", e.target.value)}
          />
          <p className="drawer-hint">
            Scoped strictly inside document content; remote URLs and @import are stripped.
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
              Copy Styled HTML
            </button>
            <button className="mac-btn" type="button" onClick={() => window.print()}>
              Print / Save PDF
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
          <div className="drawer-label">Loaded Extensions ({extensions.length})</div>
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
