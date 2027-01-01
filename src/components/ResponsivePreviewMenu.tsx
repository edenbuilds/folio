import {
  canRotatePreset,
  formatResponsiveLabel,
  RESPONSIVE_PRESETS,
  type ResponsivePreset,
  type ResponsivePreviewState,
} from "../lib/responsivePreview";
import {
  DesktopIcon,
  FitWidthIcon,
  PhoneIcon,
  ResizeWidthIcon,
  RotateIcon,
  TabletIcon,
} from "./Icons";

export function ResponsivePresetIcon({ preset, size = 14 }: { preset: ResponsivePreset; size?: number }) {
  switch (preset) {
    case "fit":
      return <FitWidthIcon size={size} />;
    case "desktop":
      return <DesktopIcon size={size} />;
    case "tablet":
      return <TabletIcon size={size} />;
    case "phone":
      return <PhoneIcon size={size} />;
    case "custom":
      return <ResizeWidthIcon size={size} />;
  }
}

export function ResponsivePreviewControl({
  state,
  onSelectPreset,
  onRotate,
}: {
  state: ResponsivePreviewState;
  onSelectPreset: (preset: ResponsivePreset) => void;
  onRotate: () => void;
}) {
  const rotatable = canRotatePreset(state.preset);
  return (
    <div className="rp-menu-block" role="group" aria-label="Responsive preview">
      <div className="rp-menu-head">
        <span className="rp-menu-title">Responsive Preview</span>
        <span className="rp-menu-readout">{formatResponsiveLabel(state)}</span>
      </div>
      <div className="rp-segmented" role="radiogroup" aria-label="Viewport preset">
        {RESPONSIVE_PRESETS.map((opt) => {
          const active = state.preset === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={active}
              className={`rp-seg-btn ${active ? "is-active" : ""}`}
              title={`${opt.label} (${opt.shortcut})`}
              onClick={() => onSelectPreset(opt.id)}
            >
              <ResponsivePresetIcon preset={opt.id} size={14} />
              <span>{opt.shortLabel}</span>
            </button>
          );
        })}
      </div>
      {rotatable && (
        <button
          type="button"
          className="rp-rotate-btn"
          title="Rotate orientation (Cmd+Opt+R)"
          onClick={onRotate}
        >
          <RotateIcon size={14} />
          <span>
            Rotate to {state.orientation === "portrait" ? "Landscape" : "Portrait"}
          </span>
          <kbd className="popover-kbd">Cmd+Opt+R</kbd>
        </button>
      )}
    </div>
  );
}
