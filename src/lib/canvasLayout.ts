export const CANVAS_LAYOUT_STORAGE_KEY = "folio.canvas.layout.v1";

export const GRID_SIZE = 24;
export const CARD_GAP = 24;
export const MIN_CARD_WIDTH = 260;
export const MAX_CARD_WIDTH = 720;
export const MIN_CARD_HEIGHT = 200;
export const MAX_CARD_HEIGHT = 640;
export const DEFAULT_CARD_WIDTH = 312;
export const DEFAULT_CARD_HEIGHT = 240;
export const MIN_ZOOM = 0.4;
export const MAX_ZOOM = 1.6;

export interface CardRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StoredCardGeometry {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CanvasViewport {
  panX: number;
  panY: number;
  zoom: number;
}

export interface CanvasLayoutState {
  cards: Record<string, StoredCardGeometry>;
  viewport: CanvasViewport;
}

export interface LayoutOptions {
  grid?: number;
  gap?: number;
}

export function defaultViewport(): CanvasViewport {
  return { panX: 0, panY: 0, zoom: 1 };
}

export function snapToGrid(value: number, grid: number = GRID_SIZE): number {
  if (!Number.isFinite(value) || grid <= 0) return 0;
  const snapped = Math.round(value / grid) * grid;
  return snapped === 0 ? 0 : snapped;
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom * 100) / 100));
}

export function clampCardSize(
  w: number,
  h: number,
  grid: number = GRID_SIZE
): { w: number; h: number } {
  const clampSnapped = (value: number, min: number, max: number): number => {
    const safe = Number.isFinite(value) ? value : min;
    const clamped = Math.min(max, Math.max(min, safe));
    if (grid <= 0) return Math.round(clamped);
    let snapped = Math.round(clamped / grid) * grid;
    if (snapped < min) snapped = Math.ceil(min / grid) * grid;
    if (snapped > max) snapped = Math.floor(max / grid) * grid;
    return Math.min(max, Math.max(min, snapped));
  };
  return {
    w: clampSnapped(w, MIN_CARD_WIDTH, MAX_CARD_WIDTH),
    h: clampSnapped(h, MIN_CARD_HEIGHT, MAX_CARD_HEIGHT),
  };
}

export function snapCardRect(rect: CardRect, grid: number = GRID_SIZE): CardRect {
  const size = clampCardSize(rect.w, rect.h, grid);
  return {
    id: rect.id,
    x: snapToGrid(rect.x, grid),
    y: snapToGrid(rect.y, grid),
    w: size.w,
    h: size.h,
  };
}

/**
 * Returns true if two rectangles overlap or violate the minimum gap clearance.
 * Touching at exact `gap` distance is considered non-overlapping.
 */
export function rectsOverlap(
  a: Pick<CardRect, "x" | "y" | "w" | "h">,
  b: Pick<CardRect, "x" | "y" | "w" | "h">,
  gap: number = CARD_GAP
): boolean {
  return (
    a.x < b.x + b.w + gap &&
    a.x + a.w + gap > b.x &&
    a.y < b.y + b.h + gap &&
    a.y + a.h + gap > b.y
  );
}

export function hasAnyOverlap(cards: CardRect[], gap: number = CARD_GAP): boolean {
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      if (rectsOverlap(cards[i], cards[j], gap)) {
        return true;
      }
    }
  }
  return false;
}

function isFreeSlot(
  x: number,
  y: number,
  w: number,
  h: number,
  occupied: CardRect[],
  gap: number
): boolean {
  const probe = { x, y, w, h };
  for (let i = 0; i < occupied.length; i++) {
    if (rectsOverlap(probe, occupied[i], gap)) {
      return false;
    }
  }
  return true;
}

/**
 * Finds the nearest free grid-snapped (x, y) slot for a rectangle of size (w, h)
 * such that it does not overlap any rectangle in `occupied` with at least `gap` clearance.
 * Deterministic: ties are broken by smaller y, then smaller x.
 */
export function findNearestFreeSlot(
  desired: Pick<CardRect, "x" | "y" | "w" | "h">,
  occupied: CardRect[],
  opts?: LayoutOptions
): { x: number; y: number } {
  const grid = opts?.grid ?? GRID_SIZE;
  const gap = opts?.gap ?? CARD_GAP;
  const originX = snapToGrid(desired.x, grid);
  const originY = snapToGrid(desired.y, grid);
  const { w, h } = desired;

  if (occupied.length === 0 || isFreeSlot(originX, originY, w, h, occupied, gap)) {
    return { x: originX, y: originY };
  }

  let bestX = originX;
  let bestY = originY;
  let bestDistSq = Infinity;

  const consider = (cx: number, cy: number) => {
    const sx = snapToGrid(cx, grid);
    const sy = snapToGrid(cy, grid);
    const dx = sx - originX;
    const dy = sy - originY;
    const distSq = dx * dx + dy * dy;
    if (
      distSq > bestDistSq ||
      (distSq === bestDistSq && (sy > bestY || (sy === bestY && sx >= bestX)))
    ) {
      return;
    }
    if (isFreeSlot(sx, sy, w, h, occupied, gap)) {
      bestX = sx;
      bestY = sy;
      bestDistSq = distSq;
    }
  };

  // Edge-adjacent candidates around every occupied card guarantee an exact solution
  // regardless of how large or sparse the canvas is.
  for (const occ of occupied) {
    const rightX = Math.ceil((occ.x + occ.w + gap) / grid) * grid;
    const leftX = Math.floor((occ.x - w - gap) / grid) * grid;
    const bottomY = Math.ceil((occ.y + occ.h + gap) / grid) * grid;
    const topY = Math.floor((occ.y - h - gap) / grid) * grid;

    consider(rightX, originY);
    consider(leftX, originY);
    consider(originX, bottomY);
    consider(originX, topY);

    consider(rightX, occ.y);
    consider(leftX, occ.y);
    consider(occ.x, bottomY);
    consider(occ.x, topY);

    consider(rightX, bottomY);
    consider(rightX, topY);
    consider(leftX, bottomY);
    consider(leftX, topY);
  }

  // Also sample a compact grid ring around origin in case a tighter gap pocket exists.
  const maxRing = 10;
  for (let r = 1; r <= maxRing; r++) {
    const ringMinDistSq = r * grid * (r * grid);
    if (ringMinDistSq > bestDistSq) break;
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        consider(originX + dx * grid, originY + dy * grid);
      }
    }
  }

  if (Number.isFinite(bestDistSq)) {
    return { x: bestX, y: bestY };
  }

  // Guaranteed mathematical fallback: strictly to the right of the rightmost card.
  let maxRight = 0;
  for (const occ of occupied) {
    const edge = occ.x + occ.w + gap;
    if (edge > maxRight) maxRight = edge;
  }
  return { x: Math.ceil(maxRight / grid) * grid, y: originY };
}

/**
 * Resolves all overlapping cards deterministically so no two cards overlap
 * (with at least `gap` pixels between every pair).
 *
 * When `anchorId` is specified, that card stays at its snapped coordinates and
 * any colliding cards are nudged to their nearest free grid-snapped slot.
 */
export function resolveCollisions(
  cards: CardRect[],
  anchorId?: string | null,
  opts?: LayoutOptions
): CardRect[] {
  const grid = opts?.grid ?? GRID_SIZE;
  const gap = opts?.gap ?? CARD_GAP;
  if (cards.length === 0) return [];

  const snapped = cards.map((c) => snapCardRect(c, grid));
  const placed: CardRect[] = [];
  const placedMap = new Map<string, CardRect>();

  const anchor = anchorId ? snapped.find((c) => c.id === anchorId) : undefined;
  const queue = anchor
    ? [anchor, ...snapped.filter((c) => c.id !== anchor.id)]
    : snapped.slice();

  for (const card of queue) {
    if (placed.length === 0 || isFreeSlot(card.x, card.y, card.w, card.h, placed, gap)) {
      placed.push(card);
      placedMap.set(card.id, card);
    } else {
      const slot = findNearestFreeSlot(card, placed, { grid, gap });
      const resolved: CardRect = { ...card, x: slot.x, y: slot.y };
      placed.push(resolved);
      placedMap.set(resolved.id, resolved);
    }
  }

  return cards.map((c) => placedMap.get(c.id) ?? snapCardRect(c, grid));
}

/**
 * Places a new card onto the canvas without colliding with existing cards.
 */
export function placeNewCard(
  existing: CardRect[],
  spec: { id: string; x?: number; y?: number; w?: number; h?: number },
  opts?: LayoutOptions
): CardRect {
  const grid = opts?.grid ?? GRID_SIZE;
  const gap = opts?.gap ?? CARD_GAP;
  const size = clampCardSize(
    spec.w ?? DEFAULT_CARD_WIDTH,
    spec.h ?? DEFAULT_CARD_HEIGHT,
    grid
  );
  const startX = spec.x !== undefined ? snapToGrid(spec.x, grid) : GRID_SIZE * 2;
  const startY = spec.y !== undefined ? snapToGrid(spec.y, grid) : GRID_SIZE * 2;
  const slot = findNearestFreeSlot(
    { x: startX, y: startY, w: size.w, h: size.h },
    existing,
    { grid, gap }
  );
  return { id: spec.id, x: slot.x, y: slot.y, w: size.w, h: size.h };
}

/**
 * Arranges cards into a crisp Swiss grid with consistent gaps and zero overlap.
 */
export function autoArrangeCards(
  ids: string[],
  existingSizes?: Record<string, { w: number; h: number }>,
  viewportWidth: number = 1200,
  opts?: LayoutOptions
): CardRect[] {
  const grid = opts?.grid ?? GRID_SIZE;
  const gap = opts?.gap ?? CARD_GAP;
  const margin = grid * 2;
  const maxRowWidth = Math.max(
    margin * 2 + DEFAULT_CARD_WIDTH * 2 + gap,
    snapToGrid(viewportWidth - margin * 2, grid)
  );

  const arranged: CardRect[] = [];
  let cursorX = margin;
  let cursorY = margin;
  let rowMaxH = 0;

  for (const id of ids) {
    const raw = existingSizes?.[id];
    const size = clampCardSize(
      raw?.w ?? DEFAULT_CARD_WIDTH,
      raw?.h ?? DEFAULT_CARD_HEIGHT,
      grid
    );
    if (cursorX > margin && cursorX + size.w > margin + maxRowWidth) {
      cursorX = margin;
      cursorY = Math.ceil((cursorY + rowMaxH + gap) / grid) * grid;
      rowMaxH = 0;
    }
    arranged.push({
      id,
      x: snapToGrid(cursorX, grid),
      y: snapToGrid(cursorY, grid),
      w: size.w,
      h: size.h,
    });
    cursorX = Math.ceil((cursorX + size.w + gap) / grid) * grid;
    if (size.h > rowMaxH) rowMaxH = size.h;
  }

  return resolveCollisions(arranged, null, { grid, gap });
}

/**
 * Computes a viewport transform (panX, panY, zoom) that fits all cards cleanly
 * centered inside the given container dimensions.
 */
export function computeFitAllViewport(
  cards: CardRect[],
  viewW: number,
  viewH: number,
  padding: number = 64
): CanvasViewport {
  if (cards.length === 0 || viewW <= 0 || viewH <= 0) {
    return defaultViewport();
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of cards) {
    if (c.x < minX) minX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.x + c.w > maxX) maxX = c.x + c.w;
    if (c.y + c.h > maxY) maxY = c.y + c.h;
  }
  const contentW = Math.max(1, maxX - minX);
  const contentH = Math.max(1, maxY - minY);
  const availW = Math.max(120, viewW - padding * 2);
  const availH = Math.max(120, viewH - padding * 2);
  const rawZoom = Math.min(availW / contentW, availH / contentH, 1.0);
  const zoom = clampZoom(rawZoom);
  const panX = Math.round((viewW - contentW * zoom) / 2 - minX * zoom);
  const panY = Math.round((viewH - contentH * zoom) / 2 - minY * zoom);
  return { panX, panY, zoom };
}

export function loadCanvasLayout(
  storage?: Pick<Storage, "getItem"> | null
): CanvasLayoutState {
  const fallback: CanvasLayoutState = { cards: {}, viewport: defaultViewport() };
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    const raw = store?.getItem(CANVAS_LAYOUT_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<CanvasLayoutState>;
    const cards: Record<string, StoredCardGeometry> = {};
    if (parsed.cards && typeof parsed.cards === "object") {
      for (const [key, val] of Object.entries(parsed.cards)) {
        if (!val || typeof val !== "object") continue;
        const g = val as Partial<StoredCardGeometry>;
        if (
          Number.isFinite(g.x) &&
          Number.isFinite(g.y) &&
          Number.isFinite(g.w) &&
          Number.isFinite(g.h)
        ) {
          const size = clampCardSize(g.w!, g.h!);
          cards[key] = {
            x: snapToGrid(g.x!),
            y: snapToGrid(g.y!),
            w: size.w,
            h: size.h,
          };
        }
      }
    }
    const vp = parsed.viewport;
    const viewport: CanvasViewport =
      vp &&
      Number.isFinite(vp.panX) &&
      Number.isFinite(vp.panY) &&
      Number.isFinite(vp.zoom)
        ? {
            panX: Math.round(vp.panX),
            panY: Math.round(vp.panY),
            zoom: clampZoom(vp.zoom),
          }
        : defaultViewport();
    return { cards, viewport };
  } catch {
    return fallback;
  }
}

export function saveCanvasLayout(
  state: CanvasLayoutState,
  storage?: Pick<Storage, "setItem"> | null
): void {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    store?.setItem(CANVAS_LAYOUT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in sandboxed webviews.
  }
}
