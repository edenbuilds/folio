import {
  Children,
  isValidElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { CheckIcon } from "./Icons";

/* ============================================================================
   FolioMotionKit
   Clean, flat macOS HIG motion primitives inspired by DavidHDev/react-bits
   (MIT + Commons Clause License Condition v1.0, credited in THIRD_PARTY_LICENSES.md).
   Brand palette: Cobalt #3760F9, Ink #17161B, Acid Lime #D2FC59, Lavender #DAD9FB.
   Zero gradients, zero glows, zero sparkles, full prefers-reduced-motion support.
   ============================================================================ */

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    if (mq.addEventListener) {
      mq.addEventListener("change", update);
      return () => mq.removeEventListener("change", update);
    }
    mq.addListener(update);
    return () => mq.removeListener(update);
  }, []);

  return reduced;
}

/* ----------------------------------------------------------------------------
   1. Folder (compact interactive folder for Sidebar Groups & Collections)
   ---------------------------------------------------------------------------- */

export interface FolderProps {
  open?: boolean;
  size?: number;
  color?: string;
  label?: string;
  className?: string;
}

export function Folder({
  open = false,
  size = 18,
  color = "#3760F9",
  label,
  className = "",
}: FolderProps) {
  const width = Math.round(size * 1.15);
  const height = size;
  return (
    <span
      className={`fm-folder ${open ? "is-open" : ""} ${className}`.trim()}
      style={
        {
          width,
          height,
          "--fm-folder-color": color,
        } as CSSProperties
      }
      aria-hidden={label ? undefined : true}
      aria-label={label}
    >
      <span className="fm-folder-back" />
      <span className="fm-folder-card fm-folder-card-a" />
      <span className="fm-folder-card fm-folder-card-b" />
      <span className="fm-folder-card fm-folder-card-c" />
      <span className="fm-folder-front" />
    </span>
  );
}

/* ----------------------------------------------------------------------------
   2. FolderFloat (hero 3D-tilting floating folder for Welcome Screen)
   ---------------------------------------------------------------------------- */

export interface FolderFloatCard {
  id: string;
  label: string;
  sublabel?: string;
  tone: "lime" | "lavender" | "ink" | "surface";
}

export interface FolderFloatProps {
  cards?: FolderFloatCard[];
  onClick?: () => void;
  ariaLabel?: string;
  className?: string;
  caption?: string;
}

const DEFAULT_FLOAT_CARDS: FolderFloatCard[] = [
  { id: "pdf", label: "PDF", sublabel: "Sign", tone: "lime" },
  { id: "doc", label: "Aa", sublabel: "MD", tone: "lavender" },
  { id: "data", label: "{ }", sublabel: "JSON", tone: "ink" },
];

export function FolderFloat({
  cards = DEFAULT_FLOAT_CARDS,
  onClick,
  ariaLabel = "Interactive Folio folder preview",
  className = "",
  caption,
}: FolderFloatProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [hovered, setHovered] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });
  const stageRef = useRef<HTMLButtonElement>(null);

  const isOpen = hovered || pinnedOpen;

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (reducedMotion || !stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      const px = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;
      const py = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
      setTilt({
        rx: Math.max(-10, Math.min(10, -py * 16)),
        ry: Math.max(-12, Math.min(12, px * 18)),
      });
    },
    [reducedMotion]
  );

  const resetPointer = useCallback(() => {
    setHovered(false);
    setTilt({ rx: 0, ry: 0 });
  }, []);

  const handleToggle = useCallback(() => {
    setPinnedOpen((v) => !v);
    onClick?.();
  }, [onClick]);

  const visibleCards = cards.slice(0, 3);

  return (
    <div className={`fm-folder-float-wrap ${className}`.trim()}>
      <button
        ref={stageRef}
        type="button"
        className={`fm-folder-float ${isOpen ? "is-open" : ""} ${reducedMotion ? "is-reduced" : ""}`}
        aria-label={ariaLabel}
        aria-pressed={pinnedOpen}
        onPointerEnter={() => setHovered(true)}
        onPointerMove={handlePointerMove}
        onPointerLeave={resetPointer}
        onFocus={() => setHovered(true)}
        onBlur={resetPointer}
        onClick={handleToggle}
        style={
          reducedMotion
            ? undefined
            : ({
                "--fm-rx": `${tilt.rx.toFixed(2)}deg`,
                "--fm-ry": `${tilt.ry.toFixed(2)}deg`,
              } as CSSProperties)
        }
      >
        <span className="fm-ff-shell" aria-hidden="true">
          <span className="fm-ff-back" />
          <span className="fm-ff-cards">
            {visibleCards.map((card, i) => (
              <span
                key={card.id}
                className={`fm-ff-card tone-${card.tone} slot-${i}`}
              >
                <span className="fm-ff-card-label">{card.label}</span>
                {card.sublabel && (
                  <span className="fm-ff-card-sub">{card.sublabel}</span>
                )}
              </span>
            ))}
          </span>
          <span className="fm-ff-flap">
            <span className="fm-ff-tab" />
            <span className="fm-ff-body">
              <span className="fm-ff-mascot">
                <span className="fm-ff-eye" />
                <span className="fm-ff-eye" />
              </span>
            </span>
          </span>
        </span>
      </button>
      {caption && <span className="fm-ff-caption">{caption}</span>}
    </div>
  );
}

/* ----------------------------------------------------------------------------
   3. Stepper (horizontal progress stepper for E-Sign & Connect to AI)
   ---------------------------------------------------------------------------- */

export interface StepItem {
  id: string;
  label: string;
  description?: string;
}

export interface StepperProps {
  steps: readonly StepItem[];
  activeIndex: number;
  onStepChange?: (index: number) => void;
  ariaLabel?: string;
  className?: string;
  compact?: boolean;
}

export function Stepper({
  steps,
  activeIndex,
  onStepChange,
  ariaLabel = "Progress steps",
  className = "",
  compact = false,
}: StepperProps) {
  const safeIndex = Math.max(0, Math.min(Math.max(0, steps.length - 1), activeIndex));
  const totalSegments = Math.max(1, steps.length - 1);
  const progressRatio = safeIndex / totalSegments;

  return (
    <nav
      className={`fm-stepper ${compact ? "is-compact" : ""} ${className}`.trim()}
      aria-label={ariaLabel}
    >
      <div className="fm-stepper-track" aria-hidden="true">
        <span
          className="fm-stepper-progress"
          style={{ transform: `scaleX(${progressRatio})` }}
        />
      </div>
      <ol className="fm-stepper-list">
        {steps.map((step, index) => {
          const isComplete = index < safeIndex;
          const isActive = index === safeIndex;
          const interactive = Boolean(onStepChange);
          const content = (
            <>
              <span className="fm-step-circle" aria-hidden="true">
                {isComplete ? (
                  <CheckIcon />
                ) : (
                  index + 1
                )}
              </span>
              <span className="fm-step-text">
                <span className="fm-step-label">{step.label}</span>
                {step.description && !compact && (
                  <span className="fm-step-desc">{step.description}</span>
                )}
              </span>
            </>
          );

          return (
            <li
              key={step.id}
              className={`fm-step-item ${isActive ? "is-active" : ""} ${isComplete ? "is-complete" : ""}`}
              aria-current={isActive ? "step" : undefined}
            >
              {interactive ? (
                <button
                  type="button"
                  className="fm-step-btn"
                  onClick={() => onStepChange?.(index)}
                >
                  {content}
                </button>
              ) : (
                <div className="fm-step-btn is-static">{content}</div>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/* ----------------------------------------------------------------------------
   4. PinCluster (spring-expanding overlapping cluster of pinned badges)
   ---------------------------------------------------------------------------- */

export interface PinClusterItem {
  id: string;
  label: string;
  shortLabel?: string;
  meta?: string;
  color?: string;
}

export interface PinClusterProps {
  items: PinClusterItem[];
  label?: string;
  maxVisible?: number;
  onSelect?: (item: PinClusterItem) => void;
  className?: string;
  align?: "left" | "right";
  compact?: boolean;
}

const DEFAULT_PIN_COLORS = ["#3760F9", "#52515E", "#17161B", "#DAD9FB"];

export function PinCluster({
  items,
  label = "Pinned",
  maxVisible = 4,
  onSelect,
  className = "",
  align = "left",
  compact = false,
}: PinClusterProps) {
  const [expanded, setExpanded] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pinnedOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setPinnedOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [pinnedOpen]);

  const dedupedItems = useMemo(() => {
    const seen = new Set<string>();
    const out: PinClusterItem[] = [];
    for (const item of items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return out;
  }, [items]);

  if (dedupedItems.length === 0) return null;

  const isOpen = expanded || pinnedOpen;
  const shown = dedupedItems.slice(0, maxVisible);
  const extra = dedupedItems.length - shown.length;

  return (
    <div
      ref={rootRef}
      className={`fm-pin-cluster ${isOpen ? "is-open" : ""} align-${align} ${compact ? "is-compact" : ""} ${className}`.trim()}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
      onFocus={() => setExpanded(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setExpanded(false);
        }
      }}
    >
      <button
        type="button"
        className="fm-pin-trigger"
        aria-expanded={isOpen}
        aria-label={`${label}: ${dedupedItems.length} item${dedupedItems.length === 1 ? "" : "s"}`}
        onClick={(e) => {
          e.stopPropagation();
          setPinnedOpen((v) => !v);
        }}
      >
        <span className="fm-pin-dots" aria-hidden="true">
          {shown.map((item, idx) => {
            const bg = item.color ?? DEFAULT_PIN_COLORS[idx % DEFAULT_PIN_COLORS.length];
            const isLight = bg.toUpperCase() === "#D2FC59" || bg.toUpperCase() === "#DAD9FB";
            return (
              <span
                key={item.id}
                className="fm-pin-dot"
                style={
                  {
                    backgroundColor: bg,
                    color: isLight ? "#17161B" : "#FFFFFF",
                    "--fm-pin-i": idx,
                  } as CSSProperties
                }
              >
                {(item.shortLabel ?? item.label).slice(0, 1).toUpperCase()}
              </span>
            );
          })}
          {extra > 0 && <span className="fm-pin-dot is-more">+{extra}</span>}
        </span>
        <span className="fm-pin-count">
          {label} <strong className="tabular-nums">{dedupedItems.length}</strong>
        </span>
      </button>

      <div className="fm-pin-tray" role="menu" aria-label={label}>
        {dedupedItems.slice(0, 8).map((item, idx) => {
          const bg = item.color ?? DEFAULT_PIN_COLORS[idx % DEFAULT_PIN_COLORS.length];
          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="fm-pin-item"
              onClick={(e) => {
                e.stopPropagation();
                onSelect?.(item);
                setPinnedOpen(false);
                setExpanded(false);
              }}
              style={{ "--fm-pin-i": idx } as CSSProperties}
            >
              <span className="fm-pin-swatch" style={{ backgroundColor: bg }} aria-hidden="true" />
              <span className="fm-pin-item-label">{item.label}</span>
              {item.meta && <span className="fm-pin-item-meta">{item.meta}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------
   5. SourceStack (interactive stacked ranked citation / search source cards)
   ---------------------------------------------------------------------------- */

export interface SourceStackItem {
  id: string;
  rank: number;
  title: string;
  badge?: string;
  snippet?: string;
}

export interface SourceStackProps {
  items: SourceStackItem[];
  label?: string;
  onSelect?: (item: SourceStackItem) => void;
  defaultOpen?: boolean;
  className?: string;
}

export function SourceStack({
  items,
  label = "Sources",
  onSelect,
  defaultOpen = false,
  className = "",
}: SourceStackProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [hovered, setHovered] = useState(false);

  if (items.length === 0) return null;

  const isExpanded = open || hovered;
  const previewItems = items.slice(0, 3);

  return (
    <div
      className={`fm-source-stack ${isExpanded ? "is-open" : ""} ${className}`.trim()}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="fm-source-stack-head">
        <button
          type="button"
          className="fm-source-stack-toggle"
          aria-expanded={isExpanded}
          onClick={() => setOpen((v) => !v)}
        >
          <span className="fm-source-stack-count tabular-nums">{items.length}</span>
          <span>{label}</span>
          <span className="fm-source-stack-hint">{isExpanded ? "Hide" : "Fan open"}</span>
        </button>
      </div>

      {!isExpanded && (
        <div
          className="fm-source-deck"
          role="button"
          tabIndex={0}
          aria-label={`Expand ${items.length} ${label.toLowerCase()}`}
          onClick={() => setOpen(true)}
          onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setOpen(true);
            }
          }}
        >
          {previewItems.map((item, idx) => (
            <div
              key={item.id}
              className="fm-source-deck-card"
              style={{ "--fm-deck-i": idx } as CSSProperties}
            >
              <span className="fm-source-rank tabular-nums">{item.rank}</span>
              <span className="fm-source-title">{item.title}</span>
              {item.badge && <span className="fm-source-badge">{item.badge}</span>}
            </div>
          ))}
        </div>
      )}

      <div className="fm-source-expanded" aria-hidden={!isExpanded}>
        {items.map((item, idx) => (
          <button
            key={item.id}
            type="button"
            className="fm-source-card"
            onClick={() => onSelect?.(item)}
            title={item.snippet ?? item.title}
            style={{ "--fm-stack-i": idx } as CSSProperties}
          >
            <span className="fm-source-card-head">
              <span className="fm-source-rank tabular-nums">{item.rank}</span>
              <span className="fm-source-title">{item.title}</span>
              {item.badge && <span className="fm-source-badge">{item.badge}</span>}
            </span>
            {item.snippet && <span className="fm-source-snippet">{item.snippet}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------
   6. RewriteDiff (inline & split line diff with Accept / Revert actions)
   ---------------------------------------------------------------------------- */

export type DiffLineKind = "same" | "added" | "removed";

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

export function computeLineDiff(original: string, modified: string): DiffLine[] {
  const a = original.replace(/\r\n/g, "\n").split("\n");
  const b = modified.replace(/\r\n/g, "\n").split("\n");

  // Trim identical prefix/suffix first to keep LCS fast on larger docs.
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const out: DiffLine[] = [];
  for (let i = 0; i < prefix; i += 1) {
    out.push({ kind: "same", text: a[i], oldLine: i + 1, newLine: i + 1 });
  }

  const aMid = a.slice(prefix, a.length - suffix);
  const bMid = b.slice(prefix, b.length - suffix);

  // Guard LCS table memory on huge diffs; fall back to block replace when > 400x400.
  if (aMid.length * bMid.length > 160_000) {
    aMid.forEach((line, i) => {
      out.push({ kind: "removed", text: line, oldLine: prefix + i + 1, newLine: null });
    });
    bMid.forEach((line, i) => {
      out.push({ kind: "added", text: line, oldLine: null, newLine: prefix + i + 1 });
    });
  } else {
    const m = aMid.length;
    const n = bMid.length;
    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        if (aMid[i] === bMid[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (aMid[i] === bMid[j]) {
        out.push({
          kind: "same",
          text: aMid[i],
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
        });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        out.push({
          kind: "removed",
          text: aMid[i],
          oldLine: prefix + i + 1,
          newLine: null,
        });
        i += 1;
      } else {
        out.push({
          kind: "added",
          text: bMid[j],
          oldLine: null,
          newLine: prefix + j + 1,
        });
        j += 1;
      }
    }
    while (i < m) {
      out.push({ kind: "removed", text: aMid[i], oldLine: prefix + i + 1, newLine: null });
      i += 1;
    }
    while (j < n) {
      out.push({ kind: "added", text: bMid[j], oldLine: null, newLine: prefix + j + 1 });
      j += 1;
    }
  }

  for (let i = 0; i < suffix; i += 1) {
    const oldIdx = a.length - suffix + i;
    const newIdx = b.length - suffix + i;
    out.push({ kind: "same", text: a[oldIdx], oldLine: oldIdx + 1, newLine: newIdx + 1 });
  }

  return out;
}

export interface RewriteDiffProps {
  original: string;
  modified: string;
  title?: string;
  originalLabel?: string;
  modifiedLabel?: string;
  defaultMode?: "inline" | "split";
  onAccept?: () => void;
  onRevert?: () => void;
  onClose?: () => void;
  acceptLabel?: string;
  revertLabel?: string;
  className?: string;
}

export function RewriteDiff({
  original,
  modified,
  title = "Unsaved Changes",
  originalLabel = "Saved",
  modifiedLabel = "Draft",
  defaultMode = "inline",
  onAccept,
  onRevert,
  onClose,
  acceptLabel = "Keep Draft",
  revertLabel = "Revert Changes",
  className = "",
}: RewriteDiffProps) {
  const [mode, setMode] = useState<"inline" | "split">(defaultMode);
  const diffLines = useMemo(() => computeLineDiff(original, modified), [original, modified]);
  const addedCount = useMemo(() => diffLines.filter((l) => l.kind === "added").length, [diffLines]);
  const removedCount = useMemo(() => diffLines.filter((l) => l.kind === "removed").length, [diffLines]);
  const hasChanges = addedCount > 0 || removedCount > 0;

  return (
    <section className={`fm-diff ${className}`.trim()} aria-label={title}>
      <header className="fm-diff-header">
        <div className="fm-diff-title-group">
          <strong className="fm-diff-title">{title}</strong>
          <span className="fm-diff-stats tabular-nums">
            <span className="fm-diff-stat is-add">+{addedCount}</span>
            <span className="fm-diff-stat is-del">-{removedCount}</span>
          </span>
        </div>

        <div className="fm-diff-controls">
          <div className="fm-diff-mode" role="group" aria-label="Diff layout">
            <button
              type="button"
              className={`fm-diff-mode-btn ${mode === "inline" ? "is-active" : ""}`}
              aria-pressed={mode === "inline"}
              onClick={() => setMode("inline")}
            >
              Inline
            </button>
            <button
              type="button"
              className={`fm-diff-mode-btn ${mode === "split" ? "is-active" : ""}`}
              aria-pressed={mode === "split"}
              onClick={() => setMode("split")}
            >
              Split
            </button>
          </div>
          {onRevert && (
            <button
              type="button"
              className="mac-btn fm-diff-btn-revert"
              disabled={!hasChanges}
              onClick={onRevert}
            >
              {revertLabel}
            </button>
          )}
          {onAccept && (
            <button type="button" className="mac-btn primary" onClick={onAccept}>
              {acceptLabel}
            </button>
          )}
          {onClose && !onAccept && (
            <button type="button" className="mac-btn" onClick={onClose}>
              Close
            </button>
          )}
        </div>
      </header>

      {!hasChanges ? (
        <div className="fm-diff-empty">No differences from {originalLabel.toLowerCase()} version.</div>
      ) : mode === "inline" ? (
        <div className="fm-diff-body is-inline" role="region" aria-label="Inline diff">
          {diffLines.map((line, idx) => (
            <div key={idx} className={`fm-diff-row is-${line.kind}`}>
              <span className="fm-diff-ln tabular-nums">{line.oldLine ?? ""}</span>
              <span className="fm-diff-ln tabular-nums">{line.newLine ?? ""}</span>
              <span className="fm-diff-gutter" aria-hidden="true">
                {line.kind === "added" ? "+" : line.kind === "removed" ? "-" : " "}
              </span>
              <code className="fm-diff-code">{line.text || " "}</code>
            </div>
          ))}
        </div>
      ) : (
        <div className="fm-diff-split" role="region" aria-label="Side-by-side diff">
          <div className="fm-diff-col">
            <div className="fm-diff-col-head">{originalLabel}</div>
            {diffLines
              .filter((l) => l.kind !== "added")
              .map((line, idx) => (
                <div key={`l-${idx}`} className={`fm-diff-row is-${line.kind}`}>
                  <span className="fm-diff-ln tabular-nums">{line.oldLine ?? ""}</span>
                  <code className="fm-diff-code">{line.text || " "}</code>
                </div>
              ))}
          </div>
          <div className="fm-diff-col">
            <div className="fm-diff-col-head">{modifiedLabel}</div>
            {diffLines
              .filter((l) => l.kind !== "removed")
              .map((line, idx) => (
                <div key={`r-${idx}`} className={`fm-diff-row is-${line.kind}`}>
                  <span className="fm-diff-ln tabular-nums">{line.newLine ?? ""}</span>
                  <code className="fm-diff-code">{line.text || " "}</code>
                </div>
              ))}
          </div>
        </div>
      )}
    </section>
  );
}

/* ----------------------------------------------------------------------------
   7. AnimatedList (staggered spring list with top/bottom scroll fades)
   ---------------------------------------------------------------------------- */

export interface AnimatedListProps {
  children: ReactNode;
  className?: string;
  as?: "div" | "ul";
  role?: string;
  ariaLabel?: string;
  staggerMs?: number;
  maxHeight?: number | string;
}

export function AnimatedList({
  children,
  className = "",
  as = "div",
  role,
  ariaLabel,
  staggerMs = 24,
  maxHeight,
}: AnimatedListProps) {
  const reducedMotion = usePrefersReducedMotion();
  const scrollRef = useRef<HTMLDivElement & HTMLUListElement>(null);
  const [fades, setFades] = useState({ top: false, bottom: false });

  const updateFades = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const top = el.scrollTop > 2;
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 2;
    setFades((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
  }, []);

  useEffect(() => {
    updateFades();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(updateFades);
    ro.observe(el);
    return () => ro.disconnect();
  }, [children, updateFades]);

  const items = Children.toArray(children);
  const containerClass = [
    "fm-animated-list",
    fades.top ? "has-fade-top" : "",
    fades.bottom ? "has-fade-bottom" : "",
    reducedMotion ? "is-reduced" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  const style: CSSProperties | undefined = maxHeight !== undefined ? { maxHeight } : undefined;

  const content = items.map((child, idx) => {
    const key = isValidElement(child) && child.key !== null ? child.key : idx;
    const delay = reducedMotion ? 0 : Math.min(idx, 12) * staggerMs;
    const itemStyle = { "--fm-stagger-delay": `${delay}ms` } as CSSProperties;
    if (as === "ul") {
      if (isValidElement(child) && child.type === "li") {
        return (
          <div key={key} className="fm-animated-list-slot" style={itemStyle} role="presentation">
            {child}
          </div>
        );
      }
      return (
        <li key={key} className="fm-animated-list-item" style={itemStyle}>
          {child}
        </li>
      );
    }
    return (
      <div key={key} className="fm-animated-list-item" style={itemStyle}>
        {child}
      </div>
    );
  });

  if (as === "ul") {
    return (
      <ul
        ref={scrollRef}
        className={containerClass}
        role={role}
        aria-label={ariaLabel}
        style={style}
        onScroll={updateFades}
      >
        {content}
      </ul>
    );
  }

  return (
    <div
      ref={scrollRef}
      className={containerClass}
      role={role}
      aria-label={ariaLabel}
      style={style}
      onScroll={updateFades}
    >
      {content}
    </div>
  );
}
