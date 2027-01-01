import { listExtensions } from "../extensions/registry";
import {
  DEFAULT_THEME_SETTINGS,
  THEME_PRESETS,
  type TableDensity,
  type ThemeMode,
  type UserThemeSettings,
} from "../themes/presets";
import { CloseIcon, InfoIcon, KeyboardIcon, ChatIcon, PlugIcon } from "./Icons";

interface SwitchRowProps {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  onToggle: () => void;
  shortcut?: string[];
}

export function MacSwitchRow({ id, label, description, checked, onToggle, shortcut }: SwitchRowProps) {
  return (
    <div className="drawer-switch-row">
      <div className="drawer-switch-copy">
        <label htmlFor={id} className="drawer-switch-label">
          <span>{label}</span>
          {shortcut && shortcut.length > 0 && (
            <span className="drawer-switch-keys" aria-hidden="true">
              {shortcut.map((k) => (
                <kbd key={k} className="kbd-pill">
                  {k}
                </kbd>
              ))}
            </span>
          )}
        </label>
        {description && <span className="drawer-switch-desc">{description}</span>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        className={`mac-switch ${checked ? "is-checked" : ""}`}
        onClick={onToggle}
      >
        <span className="mac-switch-knob" aria-hidden="true" />
      </button>
    </div>
  );
}

const APPEARANCE_MODES: Array<{ mode: ThemeMode; label: string }> = [
  { mode: "auto", label: "System" },
  { mode: "light", label: "Light" },
  { mode: "dark", label: "Dark" },
];

interface Props {
  open: boolean;
  settings: UserThemeSettings;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  onChange: (next: UserThemeSettings) => void;
  onClose: () => void;
  onCopyStyledHtml: () => void;
  onOpenAi: () => void;
  onOpenConnectAi: () => void;
  onOpenAbout: () => void;
  onOpenShortcuts: () => void;
  onCheckForUpdates: () => void;
  updaterAvailable: boolean;
  canExportHtml: boolean;
}

export function SettingsDrawer({
  open,
  settings,
  focusMode,
  onToggleFocusMode,
  onChange,
  onClose,
  onCopyStyledHtml,
  onOpenAi,
  onOpenConnectAi,
  onOpenAbout,
  onOpenShortcuts,
  onCheckForUpdates,
  updaterAvailable,
  canExportHtml,
}: Props) {
  const update = <K extends keyof UserThemeSettings>(key: K, val: UserThemeSettings[K]) =>
    onChange({ ...settings, [key]: val });

  const extensions = listExtensions();
  const modeIndex = Math.max(
    0,
    APPEARANCE_MODES.findIndex((m) => m.mode === settings.themeMode)
  );

  return (
    <>
      <div
        className={`drawer-scrim ${open ? "is-open" : ""}`}
        aria-hidden="true"
        onClick={onClose}
      />
      <aside
        className={`side-drawer ${open ? "is-open" : ""}`}
        aria-label="Settings"
        aria-hidden={!open}
        inert={!open}
      >
        <div className="drawer-header">
          <strong>Settings</strong>
          <button
            className="icon-btn"
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            title="Close (Esc)"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="drawer-body">
          <section className="drawer-section">
            <div className="drawer-label">Appearance</div>
            <div className="segmented-toggle full-width" role="radiogroup" aria-label="Appearance">
              <div className="seg-track seg-track-3">
                <span
                  className="seg-thumb"
                  aria-hidden="true"
                  style={{ transform: `translateX(${modeIndex * 100}%)` }}
                />
                {APPEARANCE_MODES.map(({ mode, label }) => {
                  const isSelected = settings.themeMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      className={`segmented-btn ${isSelected ? "active" : ""}`}
                      onClick={() => update("themeMode", mode)}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="drawer-hint">
              Follows macOS appearance when set to System. Press Cmd+Shift+D to cycle.
            </p>
          </section>

          <section className="drawer-section">
            <div className="drawer-label">Workspace</div>
            <div className="drawer-switch-list">
              <MacSwitchRow
                id="switch-autosave"
                label="Autosave"
                description="Save Markdown, DOCX and valid JSON edits automatically."
                checked={settings.autosaveEnabled}
                onToggle={() => update("autosaveEnabled", !settings.autosaveEnabled)}
              />
              <MacSwitchRow
                id="switch-focus-mode"
                label="Focus Mode"
                description="Hide chrome and sidebar for distraction-free reading."
                checked={focusMode}
                onToggle={onToggleFocusMode}
                shortcut={["Cmd", "Opt", "F"]}
              />
              <MacSwitchRow
                id="switch-compact-toolbar"
                label="Compact Toolbar"
                description="Reduce top toolbar height and spacing."
                checked={settings.compactToolbar}
                onToggle={() => update("compactToolbar", !settings.compactToolbar)}
              />
              <MacSwitchRow
                id="switch-reading-guides"
                label="Reading Guides"
                description="Show subtle vertical measure margins in prose."
                checked={settings.readingGuides}
                onToggle={() => update("readingGuides", !settings.readingGuides)}
              />
              {updaterAvailable && (
                <MacSwitchRow
                  id="switch-auto-updates"
                  label="Automatic update checks"
                  description="Check GitHub Releases once a day for signed updates."
                  checked={settings.autoCheckUpdates}
                  onToggle={() => update("autoCheckUpdates", !settings.autoCheckUpdates)}
                />
              )}
            </div>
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
            <div className="drawer-label">AI Connections</div>
            <div className="drawer-link-list">
              <button
                className="drawer-link-row"
                type="button"
                onClick={() => {
                  onClose();
                  onOpenConnectAi();
                }}
              >
                <span className="drawer-link-left">
                  <PlugIcon />
                  <span>Connect to AI (MCP, CLI &amp; Skills)</span>
                </span>
                <kbd className="kbd-pill">MCP</kbd>
              </button>
              {settings.experimentalFeatures && (
                <button
                  className="drawer-link-row"
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAi();
                  }}
                >
                  <span className="drawer-link-left">
                    <ChatIcon />
                    <span>Document Chat <span className="exp-badge">Experimental</span></span>
                  </span>
                  <kbd className="kbd-pill">Cmd+Shift+J</kbd>
                </button>
              )}
            </div>
            <p className="drawer-hint">
              Connect Claude, Cursor, Codex, VS Code, Windsurf, Zed, or ChatGPT locally via stdio MCP.
            </p>
          </section>

          <section className="drawer-section">
            <div className="drawer-label">Experimental</div>
            <div className="drawer-switch-list">
              <MacSwitchRow
                id="switch-experimental-features"
                label="Experimental features"
                description="Show Workspace Canvas, user-installed Plugins, Groups & Tags, Custom CSS, and In-app Chat. Stored data is always preserved when turned off."
                checked={settings.experimentalFeatures}
                onToggle={() => update("experimentalFeatures", !settings.experimentalFeatures)}
              />
            </div>
          </section>

          <section className="drawer-section">
            <div className="drawer-label">Help &amp; Legal</div>
            <div className="drawer-link-list">
              <button
                className="drawer-link-row"
                type="button"
                onClick={() => {
                  onClose();
                  onOpenShortcuts();
                }}
              >
                <span className="drawer-link-left">
                  <KeyboardIcon />
                  <span>Keyboard Shortcuts</span>
                </span>
                <kbd className="kbd-pill">Cmd+/</kbd>
              </button>
              <button
                className="drawer-link-row"
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAbout();
                }}
              >
                <span className="drawer-link-left">
                  <InfoIcon />
                  <span>About Folio &amp; Acknowledgements</span>
                </span>
                <span className="kbd-pill">v0.3.3</span>
              </button>
              {updaterAvailable && (
                <button
                  className="drawer-link-row"
                  type="button"
                  onClick={() => {
                    onClose();
                    onCheckForUpdates();
                  }}
                >
                  <span className="drawer-link-left">
                    <InfoIcon />
                    <span>Check for Updates...</span>
                  </span>
                  <span className="kbd-pill">Signed</span>
                </button>
              )}
            </div>
          </section>

          {settings.experimentalFeatures && (
            <section className="drawer-section">
              <div className="drawer-label">
                Scoped Custom CSS <span className="exp-badge">Experimental</span>
              </div>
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
          )}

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

          {settings.experimentalFeatures && (
            <section className="drawer-section">
              <div className="drawer-label">
                Extensions ({extensions.length}) <span className="exp-badge">Experimental</span>
              </div>
              {extensions.map((ext) => (
                <div className="ext-row" key={ext.id}>
                  <strong>{ext.name}</strong>
                  <span>{ext.description}</span>
                </div>
              ))}
            </section>
          )}
        </div>
      </aside>
    </>
  );
}
