import { useEffect, useRef, useState } from "react";

const MIN_W = 190;
const MAX_W = 340;
const DEFAULT_W = 236;

function rubberband(overshoot: number, dim = 120, c = 0.55): number {
  return (overshoot * dim * c) / (dim + c * Math.abs(overshoot));
}

function useDampedSpring(target: number, disabled: boolean) {
  const [value, setValue] = useState(target);
  const state = useRef({ x: target, v: 0 });
  const targetRef = useRef(target);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    targetRef.current = target;
    if (disabled) {
      state.current = { x: target, v: 0 };
      setValue(target);
      return;
    }

    const omega = (2 * Math.PI) / 0.28;
    const k = omega * omega;
    const d = 2 * omega;
    let last = performance.now();

    const step = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.032);
      last = now;

      const s = state.current;
      const disp = s.x - targetRef.current;
      const accel = -k * disp - d * s.v;
      s.v += accel * dt;
      s.x += s.v * dt;

      if (Math.abs(s.x - targetRef.current) < 0.2 && Math.abs(s.v) < 0.5) {
        s.x = targetRef.current;
        s.v = 0;
        setValue(targetRef.current);
        rafRef.current = null;
        return;
      }

      setValue(s.x);
      rafRef.current = requestAnimationFrame(step);
    };

    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(step);
    }
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [target, disabled]);

  const snapImmediate = (x: number, velocity = 0) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    state.current = { x, v: velocity };
    setValue(x);
  };

  return { value, snapImmediate };
}

interface Props {
  open: boolean;
  children: React.ReactNode;
}

export function SplitSidebar({ open, children }: Props) {
  const [savedWidth, setSavedWidth] = useState(DEFAULT_W);
  const [dragging, setDragging] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const grabOffsetRef = useRef(0);
  const historyRef = useRef<Array<{ x: number; t: number }>>([]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const targetWidth = open ? savedWidth : 0;
  const { value: width, snapImmediate } = useDampedSpring(targetWidth, dragging || reducedMotion);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    grabOffsetRef.current = e.clientX - width;
    historyRef.current = [{ x: e.clientX, t: performance.now() }];
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const now = performance.now();
    historyRef.current.push({ x: e.clientX, t: now });
    if (historyRef.current.length > 6) historyRef.current.shift();
    const raw = e.clientX - grabOffsetRef.current;
    let next = raw;
    if (raw < MIN_W) next = MIN_W - rubberband(MIN_W - raw);
    else if (raw > MAX_W) next = MAX_W + rubberband(raw - MAX_W);
    snapImmediate(Math.max(0, next));
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    // Compute release velocity (px/s) for smooth velocity handoff into the spring.
    const hist = historyRef.current;
    let velocity = 0;
    if (hist.length >= 2) {
      const first = hist[0];
      const last = hist[hist.length - 1];
      const dt = (last.t - first.t) / 1000;
      if (dt > 0.004) {
        velocity = Math.max(-2400, Math.min(2400, (last.x - first.x) / dt));
      }
    }
    historyRef.current = [];
    snapImmediate(width, velocity);
    setDragging(false);
    setSavedWidth(Math.min(MAX_W, Math.max(MIN_W, width)));
  };

  return (
    <aside
      className="sidebar"
      style={{ width, opacity: open || width > 2 ? 1 : 0 }}
      aria-hidden={!open}
      aria-label="Document sidebar"
    >
      <div className="sidebar-top-spacer" data-tauri-drag-region />
      <div className="sidebar-scroll" style={{ width: savedWidth }}>
        {children}
      </div>
      {open && (
        <div
          className="sidebar-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize sidebar"
          aria-valuemin={MIN_W}
          aria-valuemax={MAX_W}
          aria-valuenow={Math.round(Math.min(MAX_W, Math.max(MIN_W, width)))}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
      )}
    </aside>
  );
}
