export type ResponsivePreset = "fit" | "desktop" | "tablet" | "phone" | "custom";
export type ResponsiveOrientation = "portrait" | "landscape";

export interface ResponsivePreviewState {
  preset: ResponsivePreset;
  orientation: ResponsiveOrientation;
  customWidth: number;
}

export const DESKTOP_WIDTH = 1280;
export const TABLET_PORTRAIT_WIDTH = 820;
export const TABLET_LANDSCAPE_WIDTH = 1180;
export const PHONE_PORTRAIT_WIDTH = 390;
export const PHONE_LANDSCAPE_WIDTH = 844;
export const MIN_PREVIEW_WIDTH = 280;
export const MAX_PREVIEW_WIDTH = 1920;
export const DEFAULT_CUSTOM_WIDTH = 960;
export const PREVIEW_GUTTER_PX = 40;
export const MIN_PREVIEW_SCALE = 0.25;

export const RESPONSIVE_STORAGE_KEY = "folio.responsivePreview.v1";

export const DEFAULT_RESPONSIVE_STATE: ResponsivePreviewState = {
  preset: "fit",
  orientation: "portrait",
  customWidth: DEFAULT_CUSTOM_WIDTH,
};

export interface ResponsivePresetOption {
  id: ResponsivePreset;
  label: string;
  shortLabel: string;
  shortcut: string;
}

export const RESPONSIVE_PRESETS: ResponsivePresetOption[] = [
  { id: "fit", label: "Fit", shortLabel: "Fit", shortcut: "Cmd+Opt+1" },
  { id: "desktop", label: "Desktop", shortLabel: "Desktop", shortcut: "Cmd+Opt+2" },
  { id: "tablet", label: "Tablet", shortLabel: "Tablet", shortcut: "Cmd+Opt+3" },
  { id: "phone", label: "Phone", shortLabel: "Phone", shortcut: "Cmd+Opt+4" },
  { id: "custom", label: "Custom", shortLabel: "Custom", shortcut: "Cmd+Opt+5" },
];

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export function clampPreviewWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_CUSTOM_WIDTH;
  return Math.min(MAX_PREVIEW_WIDTH, Math.max(MIN_PREVIEW_WIDTH, Math.round(width)));
}

export function normalizeResponsiveState(
  raw: Partial<ResponsivePreviewState> | null | undefined
): ResponsivePreviewState {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_RESPONSIVE_STATE };
  const preset: ResponsivePreset =
    raw.preset === "fit" ||
    raw.preset === "desktop" ||
    raw.preset === "tablet" ||
    raw.preset === "phone" ||
    raw.preset === "custom"
      ? raw.preset
      : "fit";
  const orientation: ResponsiveOrientation =
    raw.orientation === "landscape" ? "landscape" : "portrait";
  const customWidth =
    typeof raw.customWidth === "number"
      ? clampPreviewWidth(raw.customWidth)
      : DEFAULT_CUSTOM_WIDTH;
  return { preset, orientation, customWidth };
}

export function canRotatePreset(preset: ResponsivePreset): boolean {
  return preset === "tablet" || preset === "phone";
}

export function toggleResponsiveOrientation(
  state: ResponsivePreviewState
): ResponsivePreviewState {
  if (!canRotatePreset(state.preset)) return state;
  return {
    ...state,
    orientation: state.orientation === "portrait" ? "landscape" : "portrait",
  };
}

export function resolveTargetWidth(state: ResponsivePreviewState): number | null {
  switch (state.preset) {
    case "fit":
      return null;
    case "desktop":
      return DESKTOP_WIDTH;
    case "tablet":
      return state.orientation === "landscape"
        ? TABLET_LANDSCAPE_WIDTH
        : TABLET_PORTRAIT_WIDTH;
    case "phone":
      return state.orientation === "landscape"
        ? PHONE_LANDSCAPE_WIDTH
        : PHONE_PORTRAIT_WIDTH;
    case "custom":
      return clampPreviewWidth(state.customWidth);
  }
}

export function computePreviewScale(
  targetWidth: number | null,
  availableWidth: number,
  gutterPx = PREVIEW_GUTTER_PX
): number {
  if (targetWidth === null || targetWidth <= 0) return 1;
  if (!Number.isFinite(availableWidth) || availableWidth <= 0) return 1;
  const usable = Math.max(120, availableWidth - gutterPx);
  if (usable >= targetWidth) return 1;
  return Math.max(MIN_PREVIEW_SCALE, Math.min(1, usable / targetWidth));
}

export function computeScaledFrameHeight(
  availableHeight: number,
  scale: number,
  minLogicalHeight = 360
): number {
  const safeScale = Number.isFinite(scale) && scale > 0.05 ? scale : 1;
  const safeAvail = Number.isFinite(availableHeight) && availableHeight > 0 ? availableHeight : 600;
  return Math.max(minLogicalHeight, Math.floor(safeAvail / safeScale));
}

export function stepPreviewWidth(
  currentWidth: number,
  delta: number
): number {
  return clampPreviewWidth(currentWidth + delta);
}

/**
 * Converts a horizontal pointer delta on either resize handle of a centered,
 * possibly scaled preview frame into a clamped logical CSS pixel width.
 * Because the frame is centered, dragging one edge by `dx` changes total width by `2 * dx / scale`.
 */
export function pointerDeltaToLogicalWidth(
  startWidth: number,
  clientXDelta: number,
  scale: number,
  side: "left" | "right" = "right"
): number {
  const safeScale = Number.isFinite(scale) && scale > 0.05 ? scale : 1;
  const signedDelta = side === "left" ? -clientXDelta : clientXDelta;
  const next = startWidth + (signedDelta * 2) / safeScale;
  return clampPreviewWidth(next);
}

export function formatResponsiveLabel(state: ResponsivePreviewState): string {
  const width = resolveTargetWidth(state);
  if (width === null) return "Fit";
  switch (state.preset) {
    case "fit":
      return "Fit";
    case "desktop":
      return `Desktop · ${width}px`;
    case "tablet":
      return `Tablet ${state.orientation === "landscape" ? "Landscape" : "Portrait"} · ${width}px`;
    case "phone":
      return `Phone ${state.orientation === "landscape" ? "Landscape" : "Portrait"} · ${width}px`;
    case "custom":
      return `Custom · ${width}px`;
  }
}

export function loadResponsiveMap(
  storage?: StorageLike | null
): Record<string, ResponsivePreviewState> {
  const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  if (!store) return {};
  try {
    const raw = store.getItem(RESPONSIVE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<ResponsivePreviewState>>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, ResponsivePreviewState> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (!k || k === "__proto__" || k === "constructor" || k === "prototype") continue;
      out[k] = normalizeResponsiveState(v);
    }
    return out;
  } catch {
    return {};
  }
}

export function saveResponsiveMap(
  map: Record<string, ResponsivePreviewState>,
  storage?: StorageLike | null
): void {
  const store = storage ?? (typeof localStorage !== "undefined" ? localStorage : null);
  if (!store) return;
  try {
    // Only persist non-default entries to keep storage lean.
    const compact: Record<string, ResponsivePreviewState> = {};
    for (const [k, v] of Object.entries(map)) {
      if (v.preset === "fit" && v.orientation === "portrait" && v.customWidth === DEFAULT_CUSTOM_WIDTH) {
        continue;
      }
      compact[k] = normalizeResponsiveState(v);
    }
    store.setItem(RESPONSIVE_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

export function tabResponsiveStorageKey(tabId: string, path: string | null): string {
  return path ? `path:${path}` : `tab:${tabId}`;
}

export function isSameResponsiveState(
  a: ResponsivePreviewState,
  b: ResponsivePreviewState
): boolean {
  return (
    a.preset === b.preset &&
    a.orientation === b.orientation &&
    a.customWidth === b.customWidth
  );
}
