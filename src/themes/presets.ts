export type ThemeMode = "auto" | "light" | "dark";

export type ThemePresetId =
  | "warm-editorial"
  | "swiss-grid"
  | "paper-serif"
  | "graphite-dark"
  | "terminal-mono"
  | "newsletter-clean";

export type TableDensity = "compact" | "comfortable" | "spacious";

export interface ThemePreset {
  id: ThemePresetId;
  label: string;
  mode: ThemeMode;
  canvas: string;
  cardBg: string;
  fg: string;
  fgMuted: string;
  sidebarBg: string;
  toolbarBg: string;
  accent: string;
  fontBody: string;
  fontMono: string;
}

export interface UserThemeSettings {
  themeMode: ThemeMode;
  presetId: ThemePresetId;
  fontBody: string;
  fontMono: string;
  fontSizePx: number;
  lineHeight: number;
  measureCh: number;
  accentColor: string;
  tableDensity: TableDensity;
  customCss: string;
  autosaveEnabled: boolean;
  compactToolbar: boolean;
  readingGuides: boolean;
  experimentalFeatures: boolean;
  autoCheckUpdates: boolean;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "warm-editorial",
    label: "Folio Default",
    mode: "auto",
    canvas: "#ffffff",
    cardBg: "#f1f2f6",
    fg: "#17161b",
    fgMuted: "#52515e",
    sidebarBg: "#f1f2f6",
    toolbarBg: "#ffffff",
    accent: "#3760f9",
    fontBody:
      '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
    fontMono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "swiss-grid",
    label: "Swiss Grid",
    mode: "light",
    canvas: "#ffffff",
    cardBg: "#f1f2f6",
    fg: "#111111",
    fgMuted: "#4b5563",
    sidebarBg: "#f5f5f5",
    toolbarBg: "#ffffff",
    accent: "#e11d48",
    fontBody: '"Helvetica Neue", -apple-system, BlinkMacSystemFont, system-ui, sans-serif',
    fontMono: "ui-monospace, SFMono-Regular, Menlo, monospace",
  },
  {
    id: "paper-serif",
    label: "Paper Serif",
    mode: "light",
    canvas: "#f7f3eb",
    cardBg: "#eee8dd",
    fg: "#231f1a",
    fgMuted: "#5e5548",
    sidebarBg: "#eee8dd",
    toolbarBg: "#f7f3eb",
    accent: "#8a4f1f",
    fontBody: '"New York", "Iowan Old Style", Georgia, serif',
    fontMono: "ui-monospace, SFMono-Regular, Menlo, monospace",
  },
  {
    id: "graphite-dark",
    label: "Graphite Dark",
    mode: "dark",
    canvas: "#141318",
    cardBg: "#1c1b22",
    fg: "#f4f4f6",
    fgMuted: "#9a9aa8",
    sidebarBg: "#18171e",
    toolbarBg: "#1c1b22",
    accent: "#3760f9",
    fontBody:
      '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
    fontMono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "terminal-mono",
    label: "Terminal Mono",
    mode: "dark",
    canvas: "#0d1117",
    cardBg: "#161b22",
    fg: "#e6edf3",
    fgMuted: "#8b949e",
    sidebarBg: "#12161c",
    toolbarBg: "#0d1117",
    accent: "#3fb950",
    fontBody: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    fontMono: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "newsletter-clean",
    label: "Newsletter Clean",
    mode: "light",
    canvas: "#fdfdfd",
    cardBg: "#f1f2f6",
    fg: "#1f2937",
    fgMuted: "#4b5563",
    sidebarBg: "#f4f6f9",
    toolbarBg: "#fdfdfd",
    accent: "#3760f9",
    fontBody:
      '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
    fontMono: "ui-monospace, SFMono-Regular, Menlo, monospace",
  },
];

export const DEFAULT_THEME_SETTINGS: UserThemeSettings = {
  themeMode: "auto",
  presetId: "warm-editorial",
  fontBody: THEME_PRESETS[0].fontBody,
  fontMono: THEME_PRESETS[0].fontMono,
  fontSizePx: 15,
  lineHeight: 1.62,
  measureCh: 68,
  accentColor: "#3760f9",
  tableDensity: "comfortable",
  customCss: "",
  autosaveEnabled: true,
  compactToolbar: false,
  readingGuides: false,
  experimentalFeatures: false,
  autoCheckUpdates: true,
};

const STORAGE_KEY = "folio.themeSettings.v1";

export function getSystemPrefersDark(): boolean {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

export function resolveEffectiveTheme(
  mode: ThemeMode,
  systemPrefersDark: boolean = getSystemPrefersDark()
): "light" | "dark" {
  if (mode === "light") return "light";
  if (mode === "dark") return "dark";
  return systemPrefersDark ? "dark" : "light";
}

export function cycleThemeMode(current: ThemeMode): ThemeMode {
  if (current === "auto") return "light";
  if (current === "light") return "dark";
  return "auto";
}

export function themeModeLabel(mode: ThemeMode): string {
  if (mode === "light") return "Light";
  if (mode === "dark") return "Dark";
  return "System";
}

export function loadThemeSettings(): UserThemeSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_THEME_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<UserThemeSettings>;
    const themeMode: ThemeMode =
      parsed.themeMode === "light" || parsed.themeMode === "dark" || parsed.themeMode === "auto"
        ? parsed.themeMode
        : "auto";
    return {
      ...DEFAULT_THEME_SETTINGS,
      ...parsed,
      themeMode,
      fontSizePx: Math.min(24, Math.max(12, Number(parsed.fontSizePx ?? 15))),
      lineHeight: Math.min(2.2, Math.max(1.2, Number(parsed.lineHeight ?? 1.62))),
      measureCh: Math.min(110, Math.max(48, Number(parsed.measureCh ?? 68))),
      customCss: typeof parsed.customCss === "string" ? parsed.customCss.slice(0, 12_000) : "",
      autosaveEnabled: typeof parsed.autosaveEnabled === "boolean" ? parsed.autosaveEnabled : true,
      compactToolbar: typeof parsed.compactToolbar === "boolean" ? parsed.compactToolbar : false,
      readingGuides: typeof parsed.readingGuides === "boolean" ? parsed.readingGuides : false,
      experimentalFeatures:
        typeof parsed.experimentalFeatures === "boolean" ? parsed.experimentalFeatures : false,
      autoCheckUpdates:
        typeof parsed.autoCheckUpdates === "boolean" ? parsed.autoCheckUpdates : true,
    };
  } catch {
    return DEFAULT_THEME_SETTINGS;
  }
}

export function saveThemeSettings(settings: UserThemeSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors in restricted webviews.
  }
}

/** Strips style-breakout and remote-resource directives before scoping user CSS. */
export function sanitizeScopedCss(raw: string): string {
  const cleaned = raw
    .replace(/<\/?style[^>]*>/gi, "")
    .replace(/@import\b[^;]*;?/gi, "")
    .replace(/url\s*\(\s*['"]?\s*(?:https?:|javascript:|file:|\/\/)[^)]*\)/gi, "none")
    .slice(0, 12_000)
    .trim();
  if (!cleaned) return "";
  return `@scope (.doc-prose, .tabular-viewport) {\n${cleaned}\n}`;
}

export function applyThemeSettings(
  settings: UserThemeSettings,
  systemPrefersDark: boolean = getSystemPrefersDark()
): "light" | "dark" {
  const preset = THEME_PRESETS.find((p) => p.id === settings.presetId) ?? THEME_PRESETS[0];
  const root = document.documentElement;
  const effectiveMode = resolveEffectiveTheme(settings.themeMode, systemPrefersDark);
  const prevMode = root.dataset.themeMode;
  const prevPreset = root.dataset.themePreset;

  if (prevMode && (prevMode !== effectiveMode || prevPreset !== preset.id)) {
    root.classList.add("theme-switching");
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        root.classList.remove("theme-switching");
      });
    });
  }

  root.dataset.themePreset = preset.id;
  root.dataset.themePreference = settings.themeMode;
  root.dataset.themeMode = effectiveMode;
  root.style.colorScheme = effectiveMode;

  root.style.setProperty("--font-body", settings.fontBody);
  root.style.setProperty("--font-mono", settings.fontMono);
  root.style.setProperty("--prose-size", `${settings.fontSizePx}px`);
  root.style.setProperty("--prose-leading", String(settings.lineHeight));
  root.style.setProperty("--prose-width", `${settings.measureCh}ch`);

  const effectiveAccent =
    effectiveMode === "dark" &&
    settings.presetId === "warm-editorial" &&
    settings.accentColor.toLowerCase() === "#3760f9"
      ? "#5c80ff"
      : settings.accentColor;

  root.style.setProperty("--accent", effectiveAccent);
  root.style.setProperty(
    "--accent-soft",
    effectiveMode === "dark" ? "rgba(55, 96, 249, 0.18)" : "#dad9fb"
  );

  const cellPad =
    settings.tableDensity === "compact"
      ? "3px 6px"
      : settings.tableDensity === "spacious"
        ? "10px 12px"
        : "6px 8px";
  root.style.setProperty("--cell-pad", cellPad);

  const useCustomPresetSurface =
    preset.id !== "warm-editorial" &&
    (settings.themeMode === "auto" || preset.mode === effectiveMode);

  if (useCustomPresetSurface) {
    root.style.setProperty("--canvas", preset.canvas);
    root.style.setProperty("--card-bg", preset.cardBg);
    root.style.setProperty("--fg", preset.fg);
    root.style.setProperty("--fg-muted", preset.fgMuted);
    root.style.setProperty("--sidebar-bg", preset.sidebarBg);
    root.style.setProperty("--toolbar-bg", preset.toolbarBg);
  } else {
    root.style.removeProperty("--canvas");
    root.style.removeProperty("--card-bg");
    root.style.removeProperty("--fg");
    root.style.removeProperty("--fg-muted");
    root.style.removeProperty("--sidebar-bg");
    root.style.removeProperty("--toolbar-bg");
  }

  let styleEl = document.getElementById("folio-user-css") as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "folio-user-css";
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = settings.experimentalFeatures ? sanitizeScopedCss(settings.customCss) : "";
  return effectiveMode;
}
