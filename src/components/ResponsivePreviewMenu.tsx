import {
  Suspense,
  lazy,
  useCallback,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  canRotatePreset,
  formatResponsiveLabel,
  MAX_PREVIEW_WIDTH,
  MIN_PREVIEW_WIDTH,
  RESPONSIVE_PRESETS,
  resolveTargetWidth,
  type ResponsivePreset,
  type ResponsivePreviewState,
} from "../lib/responsivePreview";
import {
  DesktopIcon,
  FitWidthIcon,
  ICON_SIZE,
  PhoneIcon,
  ResizeWidthIcon,
  RotateIcon,
  TabletIcon,
  type IconSize,
} from "./Icons";

export interface ResponsiveFrameLayout {
  wrapWidth: number;
  wrapHeight: number;
  frameWidth: number;
  frameHeight: number;
  scale: number;
  draggingSide: "left" | "right" | null;
}

export interface ResponsiveHandleHandlers {
  onPointerDown: (side: "left" | "right", e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onKeyDown: (side: "left" | "right", e: ReactKeyboardEvent<HTMLDivElement>) => void;
}

const LazyResponsivePreviewChrome = lazy(() =>
  import("./ResponsivePreviewFrame").then((m) => ({
    default: m.ResponsivePreviewChrome,
  }))
);

export function ResponsivePresetIcon({
  preset,
  size = ICON_SIZE,
}: {
  preset: ResponsivePreset;
  size?: IconSize;
}) {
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
              <ResponsivePresetIcon preset={opt.id} />
              <span>{opt.label}</span>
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
          <RotateIcon />
          <span>
            Rotate to {state.orientation === "portrait" ? "Landscape" : "Portrait"}
          </span>
          <kbd className="popover-kbd">Cmd+Opt+R</kbd>
        </button>
      )}
    </div>
  );
}

/**
 * Keeps a constant DOM tree around `children` across Fit <-> device transitions
 * and lazy-chunk loading so mounted editors/viewers never lose state or undo history.
 */
export function ResponsivePreviewShell({
  state,
  onCustomWidthChange,
  onRotate,
  onResetFit,
  children,
}: {
  state: ResponsivePreviewState;
  onCustomWidthChange: (width: number) => void;
  onRotate: () => void;
  onResetFit: () => void;
  children: ReactNode;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const handlersRef = useRef<ResponsiveHandleHandlers | null>(null);
  const [layout, setLayout] = useState<ResponsiveFrameLayout | null>(null);

  const targetWidth = resolveTargetWidth(state);
  const isFramed = targetWidth !== null;

  const handleLayoutChange = useCallback((next: ResponsiveFrameLayout) => {
    setLayout((prev) => {
      if (
        prev &&
        prev.wrapWidth === next.wrapWidth &&
        prev.wrapHeight === next.wrapHeight &&
        prev.frameWidth === next.frameWidth &&
        prev.frameHeight === next.frameHeight &&
        prev.scale === next.scale &&
        prev.draggingSide === next.draggingSide
      ) {
        return prev;
      }
      return next;
    });
  }, []);

  const activeLayout = isFramed ? layout : null;
  const effectiveWidth = activeLayout?.frameWidth ?? targetWidth ?? undefined;
  const effectiveScale = activeLayout?.scale ?? 1;

  return (
    <div
      ref={stageRef}
      className={
        isFramed
          ? `rp-stage ${activeLayout?.draggingSide ? "is-dragging" : ""}`
          : "rp-passthrough"
      }
    >
      {isFramed ? (
        <Suspense fallback={null}>
          <LazyResponsivePreviewChrome
            state={state}
            stageRef={stageRef}
            handlersRef={handlersRef}
            onCustomWidthChange={onCustomWidthChange}
            onRotate={onRotate}
            onResetFit={onResetFit}
            onLayoutChange={handleLayoutChange}
          />
        </Suspense>
      ) : null}

      <div
        className={isFramed ? "rp-viewport-wrap" : "rp-passthrough-wrap"}
        style={
          isFramed
            ? {
                width: `${activeLayout?.wrapWidth ?? targetWidth}px`,
                height: activeLayout?.wrapHeight ? `${activeLayout.wrapHeight}px` : undefined,
              }
            : undefined
        }
      >
        {isFramed ? (
          <div
            className={`rp-handle rp-handle-left ${activeLayout?.draggingSide === "left" ? "is-active" : ""}`}
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize preview left edge"
            aria-valuemin={MIN_PREVIEW_WIDTH}
            aria-valuemax={MAX_PREVIEW_WIDTH}
            aria-valuenow={targetWidth}
            aria-valuetext={`${targetWidth}px`}
            title="Drag or use arrow keys to resize preview width"
            onPointerDown={(e) => handlersRef.current?.onPointerDown("left", e)}
            onPointerMove={(e) => handlersRef.current?.onPointerMove(e)}
            onPointerUp={(e) => handlersRef.current?.onPointerUp(e)}
            onPointerCancel={(e) => handlersRef.current?.onPointerUp(e)}
            onKeyDown={(e) => handlersRef.current?.onKeyDown("left", e)}
          />
        ) : null}

        <div
          className={isFramed ? "rp-frame" : "rp-passthrough-frame"}
          style={
            isFramed
              ? {
                  width: `${effectiveWidth}px`,
                  height: activeLayout?.frameHeight ? `${activeLayout.frameHeight}px` : "100%",
                  transform: effectiveScale < 1 ? `scale(${effectiveScale})` : undefined,
                  transformOrigin: "top left",
                }
              : undefined
          }
        >
          {children}
        </div>

        {isFramed ? (
          <div
            className={`rp-handle rp-handle-right ${activeLayout?.draggingSide === "right" ? "is-active" : ""}`}
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize preview right edge"
            aria-valuemin={MIN_PREVIEW_WIDTH}
            aria-valuemax={MAX_PREVIEW_WIDTH}
            aria-valuenow={targetWidth}
            aria-valuetext={`${targetWidth}px`}
            title="Drag or use arrow keys to resize preview width"
            onPointerDown={(e) => handlersRef.current?.onPointerDown("right", e)}
            onPointerMove={(e) => handlersRef.current?.onPointerMove(e)}
            onPointerUp={(e) => handlersRef.current?.onPointerUp(e)}
            onPointerCancel={(e) => handlersRef.current?.onPointerUp(e)}
            onKeyDown={(e) => handlersRef.current?.onKeyDown("right", e)}
          />
        ) : null}
      </div>
    </div>
  );
}
