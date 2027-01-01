import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  autoArrangeCards,
  CARD_GAP,
  clampCardSize,
  clampZoom,
  computeFitAllViewport,
  DEFAULT_CARD_HEIGHT,
  DEFAULT_CARD_WIDTH,
  GRID_SIZE,
  loadCanvasLayout,
  MAX_CARD_HEIGHT,
  MAX_CARD_WIDTH,
  MAX_ZOOM,
  MIN_CARD_HEIGHT,
  MIN_CARD_WIDTH,
  MIN_ZOOM,
  placeNewCard,
  resolveCollisions,
  saveCanvasLayout,
  snapToGrid,
  type CanvasLayoutState,
  type CanvasViewport,
  type CardRect,
  type StoredCardGeometry,
} from "../lib/canvasLayout";
import type { FileBadgeKind } from "../lib/format";
import {
  CloseIcon,
  KindBadge,
  OpenExternalIcon,
  PinIcon,
  PlusIcon,
  SplitViewIcon,
} from "./Icons";

export interface CanvasCardItem {
  tabId: string;
  storageKey: string;
  title: string;
  path: string | null;
  badge: FileBadgeKind;
  sizeLabel: string;
  summaryStats: string[];
  excerptLines: string[];
  imageUrl?: string;
  isDirty: boolean;
  isActive: boolean;
  isSecondary: boolean;
  isWelcome?: boolean;
  groupId?: string | null;
  groupName?: string | null;
  groupColor?: string | null;
  pinned?: boolean;
  tags?: string[];
}

export interface WorkspaceCanvasHandle {
  /**
   * Reserves a snapped, collision-free card slot at the given client coordinates
   * and persists it so a newly opened document appears right where it was dropped.
   */
  reserveSlotAtClientPoint: (
    storageKey: string,
    clientX: number,
    clientY: number
  ) => void;
  fitAll: () => void;
  autoArrange: () => void;
}

interface Props {
  items: CanvasCardItem[];
  isFileDragging: boolean;
  onOpenCard: (tabId: string) => void;
  onSplitCard: (tabId: string) => void;
  onCloseCard: (tabId: string) => void;
  onOpenFile: () => void;
  onExitCanvas: () => void;
  onCardHover?: (item: CanvasCardItem, rect: DOMRect) => void;
  onCardHoverEnd?: () => void;
}

type InteractionState =
  | {
      kind: "pan";
      pointerId: number;
      startClientX: number;
      startClientY: number;
      startPanX: number;
      startPanY: number;
    }
  | {
      kind: "drag";
      pointerId: number;
      storageKey: string;
      startClientX: number;
      startClientY: number;
      startX: number;
      startY: number;
      w: number;
      h: number;
      liveX: number;
      liveY: number;
    }
  | {
      kind: "resize";
      pointerId: number;
      storageKey: string;
      startClientX: number;
      startClientY: number;
      startW: number;
      startH: number;
      x: number;
      y: number;
      liveW: number;
      liveH: number;
    };

function buildSyncedCardRects(
  items: CanvasCardItem[],
  savedCards: Record<string, StoredCardGeometry>,
  containerWidth: number
): CardRect[] {
  const known: CardRect[] = [];
  const missing: CanvasCardItem[] = [];

  for (const item of items) {
    const stored = savedCards[item.storageKey];
    if (stored) {
      known.push({
        id: item.storageKey,
        x: stored.x,
        y: stored.y,
        w: stored.w,
        h: stored.h,
      });
    } else {
      missing.push(item);
    }
  }

  let resolved = resolveCollisions(known, null, { grid: GRID_SIZE, gap: CARD_GAP });
  if (missing.length > 0) {
    if (resolved.length === 0) {
      resolved = autoArrangeCards(
        missing.map((m) => m.storageKey),
        undefined,
        containerWidth || 1200,
        { grid: GRID_SIZE, gap: CARD_GAP }
      );
    } else {
      for (const item of missing) {
        const placed = placeNewCard(resolved, {
          id: item.storageKey,
          w: DEFAULT_CARD_WIDTH,
          h: DEFAULT_CARD_HEIGHT,
        });
        resolved.push(placed);
      }
    }
  }

  return resolved;
}

export const WorkspaceCanvas = forwardRef<WorkspaceCanvasHandle, Props>(
  function WorkspaceCanvas(
    {
      items,
      isFileDragging,
      onOpenCard,
      onSplitCard,
      onCloseCard,
      onOpenFile,
      onExitCanvas,
      onCardHover,
      onCardHoverEnd,
    },
    ref
  ) {
    const viewportRef = useRef<HTMLDivElement>(null);
    const savedStateRef = useRef<CanvasLayoutState>(loadCanvasLayout());
    const [viewport, setViewport] = useState<CanvasViewport>(
      () => savedStateRef.current.viewport
    );
    const [cardRects, setCardRects] = useState<CardRect[]>(() =>
      buildSyncedCardRects(items, savedStateRef.current.cards, 1200)
    );
    const [interaction, setInteraction] = useState<InteractionState | null>(null);
    const [spaceHeld, setSpaceHeld] = useState(false);

    const cardRectsRef = useRef(cardRects);
    const viewportStateRef = useRef(viewport);
    const itemsRef = useRef(items);
    const saveTimerRef = useRef<number | null>(null);

    cardRectsRef.current = cardRects;
    viewportStateRef.current = viewport;
    itemsRef.current = items;

    const persistLayout = useCallback(
      (rects: CardRect[], vp: CanvasViewport, immediate = false) => {
        const nextCards: Record<string, StoredCardGeometry> = {
          ...savedStateRef.current.cards,
        };
        for (const r of rects) {
          nextCards[r.id] = { x: r.x, y: r.y, w: r.w, h: r.h };
        }
        const nextState: CanvasLayoutState = { cards: nextCards, viewport: vp };
        savedStateRef.current = nextState;

        if (saveTimerRef.current !== null) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        if (immediate) {
          saveCanvasLayout(nextState);
        } else {
          saveTimerRef.current = window.setTimeout(() => {
            saveTimerRef.current = null;
            saveCanvasLayout(savedStateRef.current);
          }, 180);
        }
      },
      []
    );

    useEffect(() => {
      return () => {
        if (saveTimerRef.current !== null) {
          window.clearTimeout(saveTimerRef.current);
          saveCanvasLayout(savedStateRef.current);
        }
      };
    }, []);

    // Keep card rects synchronized whenever tabs are opened, renamed, or closed.
    const itemsKey = items.map((i) => i.storageKey).join("\n");
    useEffect(() => {
      const containerW = viewportRef.current?.clientWidth || 1200;
      const merged: Record<string, StoredCardGeometry> = {
        ...savedStateRef.current.cards,
      };
      for (const r of cardRectsRef.current) {
        merged[r.id] = { x: r.x, y: r.y, w: r.w, h: r.h };
      }
      const next = buildSyncedCardRects(itemsRef.current, merged, containerW);
      setCardRects(next);
      persistLayout(next, viewportStateRef.current, true);
    }, [itemsKey, persistLayout]);

    // Track Space key for Space+drag panning and Escape to exit Canvas Mode.
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        const target = e.target;
        const editable =
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement ||
          (target instanceof HTMLElement && target.isContentEditable);
        if (editable) return;

        if (e.code === "Space" && !e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          setSpaceHeld(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          onExitCanvas();
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.code === "Space") {
          setSpaceHeld(false);
        }
      };
      const onBlur = () => setSpaceHeld(false);
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("keyup", onKeyUp);
      window.addEventListener("blur", onBlur);
      return () => {
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
      };
    }, [onExitCanvas]);

    const applyZoomAroundPoint = useCallback(
      (nextZoomRaw: number, clientX?: number, clientY?: number) => {
        const el = viewportRef.current;
        const nextZoom = clampZoom(nextZoomRaw);
        setViewport((prev) => {
          if (Math.abs(nextZoom - prev.zoom) < 0.001) return prev;
          const rect = el?.getBoundingClientRect();
          const cx =
            clientX !== undefined && rect
              ? clientX - rect.left
              : (rect?.width ?? 0) / 2;
          const cy =
            clientY !== undefined && rect
              ? clientY - rect.top
              : (rect?.height ?? 0) / 2;
          const worldX = (cx - prev.panX) / prev.zoom;
          const worldY = (cy - prev.panY) / prev.zoom;
          const next: CanvasViewport = {
            zoom: nextZoom,
            panX: Math.round(cx - worldX * nextZoom),
            panY: Math.round(cy - worldY * nextZoom),
          };
          persistLayout(cardRectsRef.current, next);
          return next;
        });
      },
      [persistLayout]
    );

    const handleFitAll = useCallback(() => {
      const el = viewportRef.current;
      if (!el) return;
      const next = computeFitAllViewport(
        cardRectsRef.current,
        el.clientWidth,
        el.clientHeight,
        64
      );
      setViewport(next);
      persistLayout(cardRectsRef.current, next, true);
    }, [persistLayout]);

    const handleAutoArrange = useCallback(() => {
      const el = viewportRef.current;
      const sizes: Record<string, { w: number; h: number }> = {};
      for (const r of cardRectsRef.current) {
        sizes[r.id] = { w: r.w, h: r.h };
      }
      const next = autoArrangeCards(
        itemsRef.current.map((i) => i.storageKey),
        sizes,
        el?.clientWidth || 1200,
        { grid: GRID_SIZE, gap: CARD_GAP }
      );
      setCardRects(next);
      const vp = el
        ? computeFitAllViewport(next, el.clientWidth, el.clientHeight, 64)
        : viewportStateRef.current;
      setViewport(vp);
      persistLayout(next, vp, true);
    }, [persistLayout]);

    useImperativeHandle(
      ref,
      () => ({
        reserveSlotAtClientPoint: (
          storageKey: string,
          clientX: number,
          clientY: number
        ) => {
          const el = viewportRef.current;
          const rect = el?.getBoundingClientRect();
          const vp = viewportStateRef.current;
          const worldX = rect
            ? (clientX - rect.left - vp.panX) / vp.zoom - DEFAULT_CARD_WIDTH / 2
            : 48;
          const worldY = rect
            ? (clientY - rect.top - vp.panY) / vp.zoom - DEFAULT_CARD_HEIGHT / 2
            : 48;
          const existing = cardRectsRef.current.filter((c) => c.id !== storageKey);
          const placed = placeNewCard(existing, {
            id: storageKey,
            x: worldX,
            y: worldY,
            w: DEFAULT_CARD_WIDTH,
            h: DEFAULT_CARD_HEIGHT,
          });
          const nextState: CanvasLayoutState = {
            cards: {
              ...savedStateRef.current.cards,
              [storageKey]: {
                x: placed.x,
                y: placed.y,
                w: placed.w,
                h: placed.h,
              },
            },
            viewport: vp,
          };
          savedStateRef.current = nextState;
          saveCanvasLayout(nextState);
          setCardRects((prev) => {
            const without = prev.filter((c) => c.id !== storageKey);
            return resolveCollisions([...without, placed], storageKey, {
              grid: GRID_SIZE,
              gap: CARD_GAP,
            });
          });
        },
        fitAll: handleFitAll,
        autoArrange: handleAutoArrange,
      }),
      [handleFitAll, handleAutoArrange]
    );

    const handleWheel = useCallback(
      (e: ReactWheelEvent<HTMLDivElement>) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          const zoomFactor = e.deltaY < 0 ? 1.08 : 0.92;
          applyZoomAroundPoint(
            viewportStateRef.current.zoom * zoomFactor,
            e.clientX,
            e.clientY
          );
          return;
        }
        e.preventDefault();
        setViewport((prev) => {
          const next: CanvasViewport = {
            ...prev,
            panX: Math.round(prev.panX - e.deltaX),
            panY: Math.round(prev.panY - e.deltaY),
          };
          persistLayout(cardRectsRef.current, next);
          return next;
        });
      },
      [applyZoomAroundPoint, persistLayout]
    );

    const handleViewportPointerDown = useCallback(
      (e: ReactPointerEvent<HTMLDivElement>) => {
        if (e.button !== 0 && e.button !== 1) return;
        const target = e.target as HTMLElement;
        const onCard = Boolean(target.closest(".canvas-card"));
        const onControls = Boolean(target.closest(".canvas-controls"));
        const onEmptyAction = Boolean(target.closest(".canvas-open-card-slot"));
        if (onControls || (onEmptyAction && !spaceHeld)) return;
        if (onCard && !spaceHeld && e.button === 0) return;

        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setInteraction({
          kind: "pan",
          pointerId: e.pointerId,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPanX: viewportStateRef.current.panX,
          startPanY: viewportStateRef.current.panY,
        });
      },
      [spaceHeld]
    );

    const handleCardPointerDown = useCallback(
      (e: ReactPointerEvent<HTMLElement>, rect: CardRect) => {
        if (e.button !== 0 || spaceHeld) return;
        const target = e.target as HTMLElement;
        if (
          target.closest(".canvas-card-actions") ||
          target.closest(".canvas-card-resize")
        ) {
          return;
        }
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        setInteraction({
          kind: "drag",
          pointerId: e.pointerId,
          storageKey: rect.id,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startX: rect.x,
          startY: rect.y,
          w: rect.w,
          h: rect.h,
          liveX: rect.x,
          liveY: rect.y,
        });
      },
      [spaceHeld]
    );

    const handleResizePointerDown = useCallback(
      (e: ReactPointerEvent<HTMLButtonElement>, rect: CardRect) => {
        if (e.button !== 0 || spaceHeld) return;
        e.stopPropagation();
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        setInteraction({
          kind: "resize",
          pointerId: e.pointerId,
          storageKey: rect.id,
          startClientX: e.clientX,
          startClientY: e.clientY,
          startW: rect.w,
          startH: rect.h,
          x: rect.x,
          y: rect.y,
          liveW: rect.w,
          liveH: rect.h,
        });
      },
      [spaceHeld]
    );

    const handlePointerMove = useCallback(
      (e: ReactPointerEvent<HTMLDivElement>) => {
        if (!interaction || interaction.pointerId !== e.pointerId) return;
        if (interaction.kind === "pan") {
          const dx = e.clientX - interaction.startClientX;
          const dy = e.clientY - interaction.startClientY;
          setViewport((prev) => ({
            ...prev,
            panX: Math.round(interaction.startPanX + dx),
            panY: Math.round(interaction.startPanY + dy),
          }));
        } else if (interaction.kind === "drag") {
          const z = viewportStateRef.current.zoom;
          const dx = (e.clientX - interaction.startClientX) / z;
          const dy = (e.clientY - interaction.startClientY) / z;
          setInteraction({
            ...interaction,
            liveX: interaction.startX + dx,
            liveY: interaction.startY + dy,
          });
        } else if (interaction.kind === "resize") {
          const z = viewportStateRef.current.zoom;
          const dx = (e.clientX - interaction.startClientX) / z;
          const dy = (e.clientY - interaction.startClientY) / z;
          const liveW = Math.min(
            MAX_CARD_WIDTH,
            Math.max(MIN_CARD_WIDTH, Math.round(interaction.startW + dx))
          );
          const liveH = Math.min(
            MAX_CARD_HEIGHT,
            Math.max(MIN_CARD_HEIGHT, Math.round(interaction.startH + dy))
          );
          setInteraction({
            ...interaction,
            liveW,
            liveH,
          });
        }
      },
      [interaction]
    );

    const finishInteraction = useCallback(
      (e: ReactPointerEvent<HTMLDivElement>) => {
        if (!interaction || interaction.pointerId !== e.pointerId) return;
        if (interaction.kind === "pan") {
          persistLayout(cardRectsRef.current, viewportStateRef.current, true);
        } else if (interaction.kind === "drag") {
          const snappedX = snapToGrid(interaction.liveX, GRID_SIZE);
          const snappedY = snapToGrid(interaction.liveY, GRID_SIZE);
          const updated = cardRectsRef.current.map((c) =>
            c.id === interaction.storageKey
              ? { ...c, x: snappedX, y: snappedY }
              : c
          );
          const resolved = resolveCollisions(updated, interaction.storageKey, {
            grid: GRID_SIZE,
            gap: CARD_GAP,
          });
          setCardRects(resolved);
          persistLayout(resolved, viewportStateRef.current, true);
        } else if (interaction.kind === "resize") {
          const size = clampCardSize(
            interaction.liveW,
            interaction.liveH,
            GRID_SIZE
          );
          const updated = cardRectsRef.current.map((c) =>
            c.id === interaction.storageKey ? { ...c, w: size.w, h: size.h } : c
          );
          const resolved = resolveCollisions(updated, interaction.storageKey, {
            grid: GRID_SIZE,
            gap: CARD_GAP,
          });
          setCardRects(resolved);
          persistLayout(resolved, viewportStateRef.current, true);
        }
        setInteraction(null);
      },
      [interaction, persistLayout]
    );

    const rectMap = new Map<string, CardRect>();
    for (const r of cardRects) rectMap.set(r.id, r);

    const gridSpacing = GRID_SIZE * viewport.zoom;
    const zoomPct = Math.round(viewport.zoom * 100);

    // Compute a clean slot for the "New Card / Open File" tile on the canvas.
    const openSlotRect = placeNewCard(
      cardRects,
      {
        id: "__new_card_slot__",
        x: cardRects.length === 0 ? 48 : undefined,
        y: cardRects.length === 0 ? 48 : undefined,
        w: DEFAULT_CARD_WIDTH,
        h: DEFAULT_CARD_HEIGHT,
      },
      { grid: GRID_SIZE, gap: CARD_GAP }
    );

    // Subtle bounding frames for grouped cards, computed purely visually without touching 24px grid snapping.
    const groupFrames: Array<{
      id: string;
      name: string;
      color: string;
      count: number;
      x: number;
      y: number;
      w: number;
      h: number;
    }> = [];
    {
      const grouped = new Map<
        string,
        {
          name: string;
          color: string;
          count: number;
          minX: number;
          minY: number;
          maxX: number;
          maxY: number;
        }
      >();
      for (const item of items) {
        if (!item.groupId || !item.groupName) continue;
        const baseRect = rectMap.get(item.storageKey);
        if (!baseRect) continue;
        const isDraggingThis =
          interaction?.kind === "drag" &&
          interaction.storageKey === item.storageKey;
        const isResizingThis =
          interaction?.kind === "resize" &&
          interaction.storageKey === item.storageKey;
        const x = isDraggingThis ? interaction.liveX : baseRect.x;
        const y = isDraggingThis ? interaction.liveY : baseRect.y;
        const w = isResizingThis ? interaction.liveW : baseRect.w;
        const h = isResizingThis ? interaction.liveH : baseRect.h;

        const existing = grouped.get(item.groupId);
        if (existing) {
          existing.count += 1;
          existing.minX = Math.min(existing.minX, x);
          existing.minY = Math.min(existing.minY, y);
          existing.maxX = Math.max(existing.maxX, x + w);
          existing.maxY = Math.max(existing.maxY, y + h);
        } else {
          grouped.set(item.groupId, {
            name: item.groupName,
            color: item.groupColor || "#3760F9",
            count: 1,
            minX: x,
            minY: y,
            maxX: x + w,
            maxY: y + h,
          });
        }
      }
      for (const [id, g] of grouped.entries()) {
        groupFrames.push({
          id,
          name: g.name,
          color: g.color,
          count: g.count,
          x: Math.round(g.minX - 14),
          y: Math.round(g.minY - 34),
          w: Math.round(g.maxX - g.minX + 28),
          h: Math.round(g.maxY - g.minY + 48),
        });
      }
    }

    return (
      <div
        ref={viewportRef}
        className={`workspace-canvas ${spaceHeld ? "is-space-pan" : ""} ${interaction?.kind === "pan" ? "is-panning" : ""} ${isFileDragging ? "is-file-dragging" : ""}`}
        style={{
          backgroundSize: `${gridSpacing}px ${gridSpacing}px`,
          backgroundPosition: `${viewport.panX}px ${viewport.panY}px`,
        }}
        role="region"
        aria-label="Workspace Canvas"
        onWheel={handleWheel}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishInteraction}
        onPointerCancel={finishInteraction}
      >
        <div
          className="canvas-world"
          style={{
            transform: `translate3d(${viewport.panX}px, ${viewport.panY}px, 0) scale(${viewport.zoom})`,
          }}
        >
          {/* Subtle labeled group frames rendered behind cards without affecting snapping */}
          {groupFrames.map((frame) => (
            <div
              key={frame.id}
              className="canvas-group-frame"
              aria-label={`Group ${frame.name}`}
              style={{
                transform: `translate3d(${frame.x}px, ${frame.y}px, 0)`,
                width: frame.w,
                height: frame.h,
                borderColor: `${frame.color}44`,
              }}
            >
              <div className="canvas-group-header">
                <span
                  className="canvas-group-dot"
                  style={{ background: frame.color }}
                  aria-hidden="true"
                />
                <span className="canvas-group-name">{frame.name}</span>
                <span className="canvas-group-count tabular-nums">{frame.count}</span>
              </div>
            </div>
          ))}

          {/* Snap preview ghost while dragging or resizing a card */}
          {interaction?.kind === "drag" && (
            <div
              className="canvas-snap-ghost"
              aria-hidden="true"
              style={{
                transform: `translate3d(${snapToGrid(interaction.liveX, GRID_SIZE)}px, ${snapToGrid(interaction.liveY, GRID_SIZE)}px, 0)`,
                width: interaction.w,
                height: interaction.h,
              }}
            />
          )}
          {interaction?.kind === "resize" && (() => {
            const ghostSize = clampCardSize(
              interaction.liveW,
              interaction.liveH,
              GRID_SIZE
            );
            return (
              <div
                className="canvas-snap-ghost"
                aria-hidden="true"
                style={{
                  transform: `translate3d(${interaction.x}px, ${interaction.y}px, 0)`,
                  width: ghostSize.w,
                  height: ghostSize.h,
                }}
              />
            );
          })()}

          {items.map((item) => {
            const baseRect = rectMap.get(item.storageKey) ?? {
              id: item.storageKey,
              x: 48,
              y: 48,
              w: DEFAULT_CARD_WIDTH,
              h: DEFAULT_CARD_HEIGHT,
            };
            const isDraggingThis =
              interaction?.kind === "drag" &&
              interaction.storageKey === item.storageKey;
            const isResizingThis =
              interaction?.kind === "resize" &&
              interaction.storageKey === item.storageKey;

            const x = isDraggingThis ? interaction.liveX : baseRect.x;
            const y = isDraggingThis ? interaction.liveY : baseRect.y;
            const w = isResizingThis ? interaction.liveW : baseRect.w;
            const h = isResizingThis ? interaction.liveH : baseRect.h;

            return (
              <article
                key={item.tabId}
                className={`canvas-card ${item.isActive ? "is-active" : ""} ${item.isSecondary ? "is-secondary" : ""} ${isDraggingThis ? "is-dragging" : ""} ${isResizingThis ? "is-resizing" : ""}`}
                style={{
                  transform: `translate3d(${x}px, ${y}px, 0)`,
                  width: w,
                  height: h,
                }}
                aria-label={item.title}
                onPointerDown={(e) => handleCardPointerDown(e, baseRect)}
                onPointerEnter={(e) => {
                  if (interaction) return;
                  onCardHover?.(item, e.currentTarget.getBoundingClientRect());
                }}
                onPointerLeave={() => onCardHoverEnd?.()}
                onDoubleClick={(e) => {
                  const target = e.target as HTMLElement;
                  if (
                    target.closest(".canvas-card-actions") ||
                    target.closest(".canvas-card-resize")
                  ) {
                    return;
                  }
                  onOpenCard(item.tabId);
                }}
              >
                <header className="canvas-card-header">
                  <div className="canvas-card-title-row">
                    <KindBadge kind={item.badge} compact />
                    <span className="canvas-card-title" title={item.path ?? item.title}>
                      {item.title}
                    </span>
                    {item.pinned && (
                      <span className="canvas-card-pin" title="Pinned" aria-label="Pinned">
                        <PinIcon size={10} filled />
                      </span>
                    )}
                    {item.isDirty && (
                      <span
                        className="canvas-card-dirty"
                        title="Unsaved changes"
                        aria-label="Unsaved changes"
                      />
                    )}
                  </div>
                  <div className="canvas-card-actions">
                    <button
                      type="button"
                      className="canvas-card-action-btn"
                      aria-label={`Open ${item.title}`}
                      title="Open document"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenCard(item.tabId);
                      }}
                    >
                      <OpenExternalIcon size={12} />
                    </button>
                    {!item.isWelcome && (
                      <button
                        type="button"
                        className="canvas-card-action-btn"
                        aria-label={`Open ${item.title} in Split View`}
                        title="Open in Split View"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSplitCard(item.tabId);
                        }}
                      >
                        <SplitViewIcon size={12} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="canvas-card-action-btn is-close"
                      aria-label={`Close ${item.title}`}
                      title="Close tab"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCloseCard(item.tabId);
                      }}
                    >
                      <CloseIcon size={11} />
                    </button>
                  </div>
                </header>

                <div className="canvas-card-body">
                  {item.imageUrl ? (
                    <div className="canvas-card-thumb-wrap">
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        className="canvas-card-thumb"
                        draggable={false}
                      />
                    </div>
                  ) : (
                    <div className="canvas-card-excerpt">
                      {item.excerptLines.length > 0 ? (
                        item.excerptLines.map((line, idx) => (
                          <p
                            key={idx}
                            className={`canvas-excerpt-line ${idx === 0 ? "is-lead" : ""}`}
                          >
                            {line}
                          </p>
                        ))
                      ) : (
                        <p className="canvas-excerpt-empty">
                          {item.isWelcome
                            ? "Empty welcome tab. Open or drop a document to begin."
                            : "Double-click to open full document preview."}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <footer className="canvas-card-footer">
                  <span className="canvas-card-meta">
                    {[item.sizeLabel, ...item.summaryStats]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className="canvas-card-hint">Double-click to open</span>
                </footer>

                <button
                  type="button"
                  className="canvas-card-resize"
                  aria-label={`Resize ${item.title}`}
                  title="Drag to resize (snaps to 24px grid)"
                  onPointerDown={(e) => handleResizePointerDown(e, baseRect)}
                />
              </article>
            );
          })}

          <button
            type="button"
            className="canvas-open-card-slot"
            style={{
              transform: `translate3d(${openSlotRect.x}px, ${openSlotRect.y}px, 0)`,
              width: openSlotRect.w,
              height: openSlotRect.h,
            }}
            onClick={onOpenFile}
          >
            <span className="canvas-open-slot-icon" aria-hidden="true">
              <PlusIcon size={18} />
            </span>
            <span className="canvas-open-slot-title">New Card / Open File</span>
            <span className="canvas-open-slot-sub">
              Click to browse or drop files anywhere on the canvas
            </span>
          </button>
        </div>

        {/* Floating flat zoom & layout toolbar */}
        <div className="canvas-controls" role="toolbar" aria-label="Canvas controls">
          <button
            type="button"
            className="canvas-ctrl-btn"
            aria-label="Zoom out"
            title="Zoom out"
            disabled={viewport.zoom <= MIN_ZOOM}
            onClick={() => applyZoomAroundPoint(viewport.zoom - 0.1)}
          >
            -
          </button>
          <button
            type="button"
            className="canvas-ctrl-btn is-zoom-readout"
            title="Reset zoom to 100%"
            onClick={() => applyZoomAroundPoint(1)}
          >
            {zoomPct}%
          </button>
          <button
            type="button"
            className="canvas-ctrl-btn"
            aria-label="Zoom in"
            title="Zoom in"
            disabled={viewport.zoom >= MAX_ZOOM}
            onClick={() => applyZoomAroundPoint(viewport.zoom + 0.1)}
          >
            +
          </button>
          <span className="canvas-ctrl-sep" aria-hidden="true" />
          <button
            type="button"
            className="canvas-ctrl-btn is-text"
            onClick={handleFitAll}
            title="Fit all cards in view"
          >
            Fit All
          </button>
          <button
            type="button"
            className="canvas-ctrl-btn is-text"
            onClick={handleAutoArrange}
            title="Arrange cards into a clean grid"
          >
            Auto-Arrange
          </button>
          <span className="canvas-ctrl-sep" aria-hidden="true" />
          <button
            type="button"
            className="canvas-ctrl-btn is-text is-primary"
            onClick={onExitCanvas}
            title="Exit Workspace Canvas (Cmd+Shift+G or Esc)"
          >
            Done
          </button>
        </div>

        <div className="canvas-legend" aria-hidden="true">
          <span>Drag background or Space + drag to pan</span>
          <span>Pinch or Cmd + scroll to zoom</span>
          <span>24px snap grid</span>
        </div>

        {isFileDragging && (
          <div className="canvas-drop-banner" aria-hidden="true">
            <div className="drop-overlay-badge">
              Drop to add card to Workspace Canvas
            </div>
          </div>
        )}
      </div>
    );
  }
);
