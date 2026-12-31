import assert from "node:assert/strict";
import test from "node:test";
import { describeOpenError } from "../src/lib/format.ts";
import { renderMarkdownPreviewHtml } from "../src/lib/markdownLite.ts";
import { fuzzyScore, reorderTabs, shortcutAction } from "../src/lib/navigation.ts";
import { compareCellValues, cycleMultiSort } from "../src/lib/sortFilter.ts";
import {
  autoArrangeCards,
  CARD_GAP,
  clampCardSize,
  computeFitAllViewport,
  GRID_SIZE,
  hasAnyOverlap,
  loadCanvasLayout,
  MAX_CARD_HEIGHT,
  MAX_CARD_WIDTH,
  MIN_CARD_HEIGHT,
  MIN_CARD_WIDTH,
  placeNewCard,
  rectsOverlap,
  resolveCollisions,
  saveCanvasLayout,
  snapToGrid,
} from "../src/lib/canvasLayout.ts";

test("corruption takes priority over the word extension", () => {
  const message = "Parse failed: File has .pdf extension but invalid or corrupt PDF header.";
  assert.equal(describeOpenError(message).title, "Unable to read this file");
  assert.equal(describeOpenError("Unsupported extension: .xyz").title, "Unsupported file format");
});

test("PDF search reads WKWebView streams without async iteration", async () => {
  const { readPageText } = await import("../src/lib/pdfText.ts");
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue({ items: [{ str: "First" }, { type: "endMarkedContent" }] });
      controller.enqueue({ items: [{ str: "page" }] });
      controller.close();
    },
  });
  Object.defineProperty(stream, Symbol.asyncIterator, { value: undefined });
  assert.equal(await readPageText(stream), "First page");
  assert.equal(stream.locked, false);
});

test("shortcutAction maps Cmd+Ctrl+S to toggle-sidebar before save", () => {
  assert.equal(shortcutAction({ key: "s", metaKey: true, ctrlKey: true }), "toggle-sidebar");
  assert.equal(shortcutAction({ key: "S", metaKey: true, ctrlKey: true }), "toggle-sidebar");
  assert.equal(
    shortcutAction({ key: "s", metaKey: true, ctrlKey: true }, { editable: true }),
    "toggle-sidebar"
  );
  assert.equal(shortcutAction({ key: "s", metaKey: true }), "save");
  assert.equal(shortcutAction({ key: "s", metaKey: true, shiftKey: true }), "save-as");
  assert.equal(shortcutAction({ key: "s", metaKey: true, ctrlKey: true, shiftKey: true }), "save-as");
});

test("shortcutAction respects editable mode for Cmd+B and maps tab cycling", () => {
  assert.equal(shortcutAction({ key: "b", metaKey: true }), "toggle-sidebar");
  assert.equal(shortcutAction({ key: "b", metaKey: true }, { editable: false }), "toggle-sidebar");
  assert.equal(shortcutAction({ key: "b", metaKey: true }, { editable: true }), undefined);

  assert.equal(shortcutAction({ key: "[", metaKey: true, shiftKey: true }), "previous-tab");
  assert.equal(shortcutAction({ key: "]", metaKey: true, shiftKey: true }), "next-tab");
  assert.equal(shortcutAction({ key: "{", metaKey: true, shiftKey: true }), "previous-tab");
  assert.equal(shortcutAction({ key: "}", metaKey: true, shiftKey: true }), "next-tab");

  assert.equal(shortcutAction({ key: "Tab", ctrlKey: true }), "next-tab");
  assert.equal(shortcutAction({ key: "Tab", ctrlKey: true, shiftKey: true }), "previous-tab");
});

test("reorderTabs moves tabs accurately and leaves input unchanged", () => {
  const original = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
  assert.deepEqual(
    reorderTabs(original, "a", "c").map((t) => t.id),
    ["b", "c", "a", "d"]
  );
  assert.deepEqual(
    reorderTabs(original, "d", "b").map((t) => t.id),
    ["a", "d", "b", "c"]
  );
  assert.deepEqual(
    reorderTabs(original, "a", "d").map((t) => t.id),
    ["b", "c", "d", "a"]
  );
  assert.equal(reorderTabs(original, "b", "b"), original);
  assert.equal(reorderTabs(original, "missing", "a"), original);
  assert.equal(reorderTabs(original, "a", "missing"), original);
  assert.deepEqual(original.map((t) => t.id), ["a", "b", "c", "d"]);
});

test("renderMarkdownPreviewHtml preserves inline code inside headings", () => {
  const md = "## Connected MCP Servers (`~/.codex/config.toml`)\n";
  const html = renderMarkdownPreviewHtml(md);
  assert.match(html, /<h2 id="connected-mcp-servers-codexconfigtoml">/);
  assert.ok(html.includes("<code>~/.codex/config.toml</code>"), html);
});

test("renderMarkdownPreviewHtml renders GFM tables cleanly without collapsing rows", () => {
  const md = [
    "Intro paragraph",
    "| Server | Type | Note |",
    "| --- | --- | --- |",
    "| `anchor` | HTTP | uses \\| pipe |",
    "| `kyte` | HTTP | `a|b` inside code |",
  ].join("\n");
  const html = renderMarkdownPreviewHtml(md);
  assert.ok(html.includes("<p>Intro paragraph</p>"), html);
  assert.ok(html.includes("<table><thead><tr><th>Server</th><th>Type</th><th>Note</th></tr></thead>"), html);
  assert.ok(html.includes("<td><code>anchor</code></td><td>HTTP</td><td>uses | pipe</td>"), html);
  assert.ok(html.includes("<td><code>kyte</code></td><td>HTTP</td><td><code>a|b</code> inside code</td>"), html);
});

test("shortcutAction maps workspace commands and print cleanly", () => {
  assert.equal(shortcutAction({ key: "k", metaKey: true }), "command-palette");
  assert.equal(shortcutAction({ key: "p", metaKey: true }), "quick-switcher");
  assert.equal(shortcutAction({ key: "p", metaKey: true, shiftKey: true }), "print");
  assert.equal(shortcutAction({ key: "\\", metaKey: true }), "toggle-split");
  assert.equal(shortcutAction({ key: "g", metaKey: true, shiftKey: true }), "toggle-canvas");
  assert.equal(shortcutAction({ key: "G", metaKey: true, shiftKey: true }), "toggle-canvas");
  assert.equal(shortcutAction({ key: "f", metaKey: true, altKey: true }), "toggle-focus");
  assert.equal(shortcutAction({ key: "f", metaKey: true }), "find");
});

test("fuzzyScore ranks exact, prefix, and boundary matches properly", () => {
  assert.ok(fuzzyScore("split", "Toggle Split View") > 0);
  assert.ok(fuzzyScore("tsv", "Toggle Split View") > 0);
  assert.ok(fuzzyScore("open", "Open File...") > fuzzyScore("open", "Reopen Recent"));
  assert.equal(fuzzyScore("zzz", "Settings"), -1);
  assert.ok(fuzzyScore("", "Anything") > 0);
});

test("compareCellValues sorts numbers, currency, dates, text, and pins empties to bottom", () => {
  assert.ok(compareCellValues("2", "10", "asc") < 0);
  assert.ok(compareCellValues("$1,250.50", "$900", "asc") > 0);
  assert.ok(compareCellValues("(50)", "10", "asc") < 0);
  assert.ok(compareCellValues("2024-01-10", "2024-02-01", "asc") < 0);
  assert.ok(compareCellValues("2024-01-10", "2024-02-01", "desc") > 0);
  assert.ok(compareCellValues("alpha", "Beta", "asc") < 0);
  assert.ok(compareCellValues("", "alpha", "asc") > 0);
  assert.ok(compareCellValues("", "alpha", "desc") > 0);
  assert.ok(compareCellValues("   ", "10", "desc") > 0);
  assert.equal(compareCellValues("", "  ", "asc"), 0);
});

test("cycleMultiSort cycles asc -> desc -> none and supports Shift multi-sort", () => {
  let s = cycleMultiSort([], 0, false);
  assert.deepEqual(s, [{ col: 0, dir: "asc" }]);
  s = cycleMultiSort(s, 0, false);
  assert.deepEqual(s, [{ col: 0, dir: "desc" }]);
  s = cycleMultiSort(s, 0, false);
  assert.deepEqual(s, []);

  // Multi-sort with Shift+Click
  s = cycleMultiSort([{ col: 0, dir: "asc" }], 2, true);
  assert.deepEqual(s, [{ col: 0, dir: "asc" }, { col: 2, dir: "asc" }]);
  s = cycleMultiSort(s, 2, true);
  assert.deepEqual(s, [{ col: 0, dir: "asc" }, { col: 2, dir: "desc" }]);
  s = cycleMultiSort(s, 2, true);
  assert.deepEqual(s, [{ col: 0, dir: "asc" }]);

  // Plain click replaces multi-sort
  s = cycleMultiSort([{ col: 0, dir: "asc" }, { col: 2, dir: "desc" }], 1, false);
  assert.deepEqual(s, [{ col: 1, dir: "asc" }]);
});

test("canvasLayout snaps coordinates and clamps card sizes to grid", () => {
  assert.equal(snapToGrid(0), 0);
  assert.equal(snapToGrid(11), 0);
  assert.equal(snapToGrid(12), 24);
  assert.equal(snapToGrid(50), 48);
  assert.equal(snapToGrid(-13), -24);

  const tiny = clampCardSize(100, 80);
  assert.ok(tiny.w >= MIN_CARD_WIDTH && tiny.w % GRID_SIZE === 0);
  assert.ok(tiny.h >= MIN_CARD_HEIGHT && tiny.h % GRID_SIZE === 0);

  const huge = clampCardSize(1500, 999);
  assert.ok(huge.w <= MAX_CARD_WIDTH && huge.w % GRID_SIZE === 0);
  assert.ok(huge.h <= MAX_CARD_HEIGHT && huge.h % GRID_SIZE === 0);
});

test("rectsOverlap respects the 24px minimum gap strictly", () => {
  const a = { id: "a", x: 0, y: 0, w: 312, h: 240 };
  const touchingWithGap = { id: "b", x: 312 + CARD_GAP, y: 0, w: 312, h: 240 };
  const tooClose = { id: "c", x: 312 + CARD_GAP - 1, y: 0, w: 312, h: 240 };
  assert.equal(rectsOverlap(a, touchingWithGap, CARD_GAP), false);
  assert.equal(rectsOverlap(a, tooClose, CARD_GAP), true);
});

test("resolveCollisions eliminates all overlaps across tight and random placements", () => {
  // All stacked on top of the exact same coordinate.
  const stacked = Array.from({ length: 8 }, (_, i) => ({
    id: `card-${i}`,
    x: 48,
    y: 48,
    w: 312,
    h: 240,
  }));
  const resolvedStacked = resolveCollisions(stacked, "card-0");
  assert.equal(hasAnyOverlap(resolvedStacked, CARD_GAP), false);
  assert.equal(resolvedStacked[0].x, 48);
  assert.equal(resolvedStacked[0].y, 48);
  for (const c of resolvedStacked) {
    assert.equal((c.x % GRID_SIZE) || 0, 0);
    assert.equal((c.y % GRID_SIZE) || 0, 0);
  }

  // Deterministic pseudo-random tight cluster.
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (let trial = 0; trial < 25; trial++) {
    const cards = Array.from({ length: 12 }, (_, i) => ({
      id: `r-${i}`,
      x: Math.floor(rand() * 400),
      y: Math.floor(rand() * 320),
      w: 264 + Math.floor(rand() * 6) * 24,
      h: 216 + Math.floor(rand() * 5) * 24,
    }));
    const anchor = `r-${trial % cards.length}`;
    const resolved = resolveCollisions(cards, anchor);
    assert.equal(hasAnyOverlap(resolved, CARD_GAP), false, `Trial ${trial} had overlap`);
    for (const c of resolved) {
      assert.equal((c.x % GRID_SIZE) || 0, 0);
      assert.equal((c.y % GRID_SIZE) || 0, 0);
    }
  }
});

test("resolveCollisions keeps resized card anchored and nudges neighbors away", () => {
  const layout = [
    { id: "a", x: 48, y: 48, w: 312, h: 240 },
    { id: "b", x: 384, y: 48, w: 312, h: 240 },
    { id: "c", x: 48, y: 312, w: 312, h: 240 },
  ];
  // Grow card "a" dramatically so it intrudes on both "b" and "c".
  const resized = layout.map((card) =>
    card.id === "a" ? { ...card, w: 624, h: 480 } : card
  );
  const resolved = resolveCollisions(resized, "a");
  const a = resolved.find((c) => c.id === "a");
  assert.equal(a.x, 48);
  assert.equal(a.y, 48);
  assert.equal(a.w, 624);
  assert.equal(a.h, 480);
  assert.equal(hasAnyOverlap(resolved, CARD_GAP), false);
});

test("placeNewCard, autoArrangeCards, computeFitAllViewport, and layout storage work cleanly", () => {
  const placed1 = placeNewCard([], { id: "d1", x: 50, y: 50 });
  const placed2 = placeNewCard([placed1], { id: "d2", x: 50, y: 50 });
  assert.equal(hasAnyOverlap([placed1, placed2], CARD_GAP), false);

  const arranged = autoArrangeCards(["a", "b", "c", "d", "e"], undefined, 1100);
  assert.equal(hasAnyOverlap(arranged, CARD_GAP), false);
  assert.equal(arranged.length, 5);

  const vp = computeFitAllViewport(arranged, 1280, 800, 64);
  assert.ok(vp.zoom >= 0.4 && vp.zoom <= 1.6);

  const mem = new Map();
  const fakeStorage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
  };
  saveCanvasLayout(
    {
      cards: {
        "/tmp/a.md": { x: 48, y: 72, w: 312, h: 240 },
      },
      viewport: { panX: 12, panY: -24, zoom: 0.85 },
    },
    fakeStorage
  );
  const loaded = loadCanvasLayout(fakeStorage);
  assert.deepEqual(loaded.cards["/tmp/a.md"], { x: 48, y: 72, w: 312, h: 240 });
  assert.deepEqual(loaded.viewport, { panX: 12, panY: -24, zoom: 0.85 });
});
