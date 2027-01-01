import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import {
  canRotatePreset,
  computePreviewScale,
  computeScaledFrameHeight,
  formatResponsiveLabel,
  MAX_PREVIEW_WIDTH,
  MIN_PREVIEW_WIDTH,
  pointerDeltaToLogicalWidth,
  resolveTargetWidth,
  stepPreviewWidth,
  type ResponsivePreviewState,
} from "../lib/responsivePreview";
import { FitWidthIcon, RotateIcon } from "./Icons";
import {
  ResponsivePresetIcon,
  type ResponsiveFrameLayout,
  type ResponsiveHandleHandlers,
} from "./ResponsivePreviewMenu";

const STAGE_CHROME_GAP_PX = 12;
const STAGE_PADDING_Y_PX = 12 + 24;

interface ChromeProps {
  state: ResponsivePreviewState;
  stageRef: RefObject<HTMLDivElement | null>;
  handlersRef: MutableRefObject<ResponsiveHandleHandlers | null>;
  onCustomWidthChange: (width: number) => void;
  onRotate: () => void;
  onResetFit: () => void;
  onLayoutChange: (layout: ResponsiveFrameLayout) => void;
}

export function ResponsivePreviewChrome({
  state,
  stageRef,
  handlersRef,
  onCustomWidthChange,
  onRotate,
  onResetFit,
  onLayoutChange,
}: ChromeProps) {
  const statusBarRef = useRef<HTMLDivElement>(null);
  const [stageSize, setStageSize] = useState({ width: 1024, height: 720, statusHeight: 30 });
  const [draggingSide, setDraggingSide] = useState<"left" | "right" | null>(null);
  const dragRef = useRef<{
    side: "left" | "right";
    startX: number;
    startWidth: number;
    scale: number;
  } | null>(null);

  const targetWidth = resolveTargetWidth(state) ?? 1280;
  const scale = computePreviewScale(targetWidth, stageSize.width);
  const wrapWidth = Math.round(targetWidth * scale);
  const wrapHeight = Math.max(
    240,
    Math.floor(stageSize.height - stageSize.statusHeight - STAGE_CHROME_GAP_PX - STAGE_PADDING_Y_PX)
  );
  const frameHeight = computeScaledFrameHeight(wrapHeight, scale);
  const rotatable = canRotatePreset(state.preset);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const width = stage.clientWidth || window.innerWidth;
      const height = stage.clientHeight || window.innerHeight;
      const statusHeight = statusBarRef.current?.offsetHeight ?? 30;
      setStageSize((prev) =>
        prev.width === width && prev.height === height && prev.statusHeight === statusHeight
          ? prev
          : { width, height, statusHeight }
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    if (statusBarRef.current) ro.observe(statusBarRef.current);
    return () => ro.disconnect();
  }, [stageRef]);

  useLayoutEffect(() => {
    onLayoutChange({
      wrapWidth,
      wrapHeight,
      frameWidth: targetWidth,
      frameHeight,
      scale,
      draggingSide,
    });
  }, [wrapWidth, wrapHeight, targetWidth, frameHeight, scale, draggingSide, onLayoutChange]);

  useEffect(() => {
    handlersRef.current = {
      onPointerDown: (side: "left" | "right", e: ReactPointerEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { side, startX: e.clientX, startWidth: targetWidth, scale };
        setDraggingSide(side);
      },
      onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
        const d = dragRef.current;
        if (!d) return;
        const nextWidth = pointerDeltaToLogicalWidth(
          d.startWidth,
          e.clientX - d.startX,
          d.scale,
          d.side
        );
        onCustomWidthChange(nextWidth);
      },
      onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => {
        if (!dragRef.current) return;
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore if capture was already released.
        }
        dragRef.current = null;
        setDraggingSide(null);
      },
      onKeyDown: (side: "left" | "right", e: ReactKeyboardEvent<HTMLDivElement>) => {
        const step = e.shiftKey ? 64 : 16;
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          const delta = side === "left" ? step : -step;
          onCustomWidthChange(stepPreviewWidth(targetWidth, delta));
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          const delta = side === "left" ? -step : step;
          onCustomWidthChange(stepPreviewWidth(targetWidth, delta));
        } else if (e.key === "Home") {
          e.preventDefault();
          onCustomWidthChange(MIN_PREVIEW_WIDTH);
        } else if (e.key === "End") {
          e.preventDefault();
          onCustomWidthChange(MAX_PREVIEW_WIDTH);
        }
      },
    };
    return () => {
      handlersRef.current = null;
    };
  }, [handlersRef, onCustomWidthChange, scale, targetWidth]);

  const zoomPercent = Math.round(scale * 100);

  return (
    <div ref={statusBarRef} className="rp-status-bar" aria-label="Responsive preview controls">
      <ResponsivePresetIcon preset={state.preset} />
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
          <RotateIcon />
        </button>
      )}
      <button
        type="button"
        className="rp-status-btn"
        aria-label="Reset preview to Fit"
        title="Fit to window (Cmd+Opt+1)"
        onClick={onResetFit}
      >
        <FitWidthIcon />
        <span>Fit</span>
      </button>
    </div>
  );
}

export default ResponsivePreviewChrome;
