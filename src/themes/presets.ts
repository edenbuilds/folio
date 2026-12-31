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
  mode: "light" | "dark" | "auto";
  canvas: string;
  fg: string;
  fgMuted: string;
  sidebarBg: string;
  toolbarBg: string;
  accent: string;
  fontBody: string;
  fontMono: string;
}

export interface UserThemeSettings {
  presetId: ThemePresetId;
  fontBody: string;
  fontMono: string;
  fontSizePx: number;
  lineHeight: number;
  measureCh: number;
  accentColor: string;
  tableDensity: TableDensity;
  customCss: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: "warm-editorial",
    label: "folio Default",
    mode: "auto",
    canvas: "#ffffff",
    fg: "#17161b",
    fgMuted: "#52515e",
    sidebarBg: "rgba(241, 242, 246, 0.88)",
    toolbarBg: "rgba(255, 255, 255, 0.82)",
    accent: "#3760f9",
    fontBody: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", system-ui, sans-serif',
    fontMono: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "swiss-grid",
    label: "Swiss Grid",
    mode: "light",
    canvas: "#ffffff",
    fg: "#111111",
    fgMuted: "#4b5563",
    sidebarBg: "rgba(245, 245, 245, 0.9)",
    toolbarBg: "rgba(255, 255, 255, 0.82)",
    accent: "#e11d48",
    fontBody: '"Helvetica Neue", -apple-system, BlinkMacSystemFont, system-ui, sans-serif',
    fontMono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "paper-serif",
    label: "Paper Serif",
    mode: "light",
    canvas: "#f7f3eb",
    fg: "#231f1a",
    fgMuted: "#5e5548",
    sidebarBg: "rgba(238, 232, 221, 0.88)",
    toolbarBg: "rgba(247, 243, 235, 0.82)",
    accent: "#8a4f1f",
    fontBody: '"New York", "Iowan Old Style", Georgia, serif',
    fontMono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "graphite-dark",
    label: "Graphite Dark",
    mode: "dark",
    canvas: "#161618",
    fg: "#f4f4f5",
    fgMuted: "#a1a1aa",
    sidebarBg: "rgba(30, 30, 34, 0.84)",
    toolbarBg: "rgba(22, 22, 24, 0.78)",
    accent: "#0a84ff",
    fontBody: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Geist", system-ui, sans-serif',
    fontMono: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "terminal-mono",
    label: "Terminal Mono",
    mode: "dark",
    canvas: "#0d1117",
    fg: "#e6edf3",
    fgMuted: "#8b949e",
    sidebarBg: "rgba(18, 22, 28, 0.9)",
    toolbarBg: "rgba(13, 17, 23, 0.86)",
    accent: "#3fb950",
    fontBody: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
    fontMono: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  {
    id: "newsletter-clean",
    label: "Newsletter Clean",
    mode: "light",
    canvas: "#fdfdfd",
    fg: "#1f2937",
    fgMuted: "#4b5563",
    sidebarBg: "rgba(244, 246, 249, 0.88)",
    toolbarBg: "rgba(253, 253, 253, 0.82)",
    accent: "#2563eb",
    fontBody: '-apple-system, BlinkMacSystemFont, "Inter", "SF Pro Text", system-ui, sans-serif',
    fontMono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  },
];

export const DEFAULT_THEME_SETTINGS: UserThemeSettings = {
  presetId: "warm-editorial",
  fontBody: THEME_PRESETS[0].fontBody,
  fontMono: THEME_PRESETS[0].fontMono,
  fontSizePx: 15,
  lineHeight: 1.62,
  measureCh: 72,
  accentColor: "#3760f9",
  tableDensity: "comfortable",
  customCss: "",
};

const STORAGE_KEY = "folio.themeSettings.v1";

export function loadThemeSettings(): UserThemeSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_THEME_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<UserThemeSettings>;
    return {
      ...DEFAULT_THEME_SETTINGS,
      ...parsed,
      fontSizePx: Math.min(24, Math.max(12, Number(parsed.fontSizePx ?? 15))),
      lineHeight: Math.min(2.2, Math.max(1.2, Number(parsed.lineHeight ?? 1.62))),
      measureCh: Math.min(110, Math.max(48, Number(parsed.measureCh ?? 72))),
      customCss: typeof parsed.customCss === "string" ? parsed.customCss.slice(0, 12_000) : "",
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

export function applyThemeSettings(settings: UserThemeSettings): void {
  const preset = THEME_PRESETS.find((p) => p.id === settings.presetId) ?? THEME_PRESETS[0];
  const root = document.documentElement;
  root.dataset.themePreset = preset.id;
  root.style.setProperty("--font-body", settings.fontBody);
  root.style.setProperty("--font-mono", settings.fontMono);
  root.style.setProperty("--prose-size", `${settings.fontSizePx}px`);
  root.style.setProperty("--prose-leading", String(settings.lineHeight));
  root.style.setProperty("--prose-width", `${settings.measureCh}ch`);
  root.style.setProperty("--accent", settings.accentColor);
  root.style.setProperty("--accent-soft", `${settings.accentColor}26`);

  const cellPad =
    settings.tableDensity === "compact"
      ? "3px 6px"
      : settings.tableDensity === "spacious"
        ? "10px 12px"
        : "6px 8px";
  root.style.setProperty("--cell-pad", cellPad);

  if (preset.mode !== "auto") {
    root.style.setProperty("--canvas", preset.canvas);
    root.style.setProperty("--fg", preset.fg);
    root.style.setProperty("--fg-muted", preset.fgMuted);
    root.style.setProperty("--sidebar-bg", preset.sidebarBg);
    root.style.setProperty("--toolbar-bg", preset.toolbarBg);
  } else {
    root.style.removeProperty("--canvas");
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
  styleEl.textContent = sanitizeScopedCss(settings.customCss);
}
