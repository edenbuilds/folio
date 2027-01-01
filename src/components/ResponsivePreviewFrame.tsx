import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  canRotatePreset,
  formatResponsiveLabel,
  pointerDeltaToLogicalWidth,
  computePreviewScale,
  resolveTargetWidth,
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

function PresetIcon({ preset, size = 14 }: { preset: ResponsivePreset; size?: number }) {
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
              <PresetIcon preset={opt.id} size={14} />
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

interface FrameProps {
  state: ResponsivePreviewState;
  onCustomWidthChange: (width: number) => void;
  onRotate: () => void;
  onResetFit: () => void;
  children: ReactNode;
}

export function ResponsivePreviewFrame({
  state,
  onCustomWidthChange,
  onRotate,
  onResetFit,
  children,
}: FrameProps) {
  const outerRef = useRef<HTMLDivElement>(null);
  const [availableWidth, setAvailableWidth] = useState(1024);
  const [draggingSide, setDraggingSide] = useState<"left" | "right" | null>(null);
  const dragRef = useRef<{
    side: "left" | "right";
    startX: number;
    startWidth: number;
    scale: number;
  } | null>(null);

  const targetWidth = resolveTargetWidth(state);
  const scale = computePreviewScale(targetWidth, availableWidth);
  const rotatable = canRotatePreset(state.preset);

  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    const measure = () => setAvailableWidth(el.clientWidth || window.innerWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (targetWidth === null) {
    return <>{children}</>;
  }

  const startDrag = (side: "left" | "right") => (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { side, startX: e.clientX, startWidth: targetWidth, scale };
    setDraggingSide(side);
  };

  const onDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const nextWidth = pointerDeltaToLogicalWidth(
      d.startWidth,
      e.clientX - d.startX,
      d.scale,
      d.side
    );
    onCustomWidthChange(nextWidth);
  };

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if capture was already released.
    }
    dragRef.current = null;
    setDraggingSide(null);
  };

  const zoomPercent = Math.round(scale * 100);

  return (
    <div ref={outerRef} className={`rp-stage ${draggingSide ? "is-dragging" : ""}`}>
      <div className="rp-status-bar" aria-label="Responsive preview controls">
        <PresetIcon preset={state.preset} size={14} />
        <span className="rp-status-label">{formatResponsiveLabel(state)}</span>
        {zoomPercent < 100 && <span className="rp-status-zoom">{zoomPercent}% fit</span>}
        {rotatable && (
          <button
            type="button"
            className="rp-status-btn"
            aria-label="Rotate preview orientation"
            title="Rotate (Cmd+Opt+R)"
            onClick={onRotate}
          >
            <RotateIcon size={14} />
          </button>
        )}
        <button
          type="button"
          className="rp-status-btn"
          aria-label="Reset preview to Fit"
          title="Fit to window (Cmd+Opt+1)"
          onClick={onResetFit}
        >
          <FitWidthIcon size={14} />
          <span>Fit</span>
        </button>
      </div>

      <div
        className="rp-viewport-wrap"
        style={{
          width: `${Math.round(targetWidth * scale)}px`,
        }}
      >
        <div
          className={`rp-handle rp-handle-left ${draggingSide === "left" ? "is-active" : ""}`}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize preview left edge"
          onPointerDown={startDrag("left")}
          onPointerMove={onDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
        <div
          className="rp-frame"
          style={{
            width: `${targetWidth}px`,
            transform: scale < 1 ? `scale(${scale})` : undefined,
            transformOrigin: "top left",
          }}
        >
          {children}
        </div>
        <div
          className={`rp-handle rp-handle-right ${draggingSide === "right" ? "is-active" : ""}`}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize preview right edge"
          onPointerDown={startDrag("right")}
          onPointerMove={onDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        />
      </div>
    </div>
  );
}
export default ResponsivePreviewFrame;
