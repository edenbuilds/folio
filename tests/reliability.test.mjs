import assert from "node:assert/strict";
import test from "node:test";
import { buildIndex, citationLabel, citedSources, groundedPrompt, queryIndex, selectScope } from "../src/lib/docIndex.ts";
import { describeOpenError } from "../src/lib/format.ts";
import { renderMarkdownPreviewHtml } from "../src/lib/markdownLite.ts";
import { fuzzyScore, reorderTabs, shortcutAction } from "../src/lib/navigation.ts";
import { compareCellValues, cycleMultiSort } from "../src/lib/sortFilter.ts";
import { parsePageRanges } from "../src/lib/pdfRanges.ts";
import { convertTextCase, csvToJson, formatJson, jsonToCsv } from "../src/lib/docTools.ts";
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

test("parsePageRanges parses valid ranges, deduplicates, and rejects invalid specs", () => {
  assert.deepEqual(parsePageRanges("1-3, 5, 7-9"), {
    ok: true,
    indices: [0, 1, 2, 4, 6, 7, 8],
  });
  assert.deepEqual(parsePageRanges("5, 2-3, 2", 6), {
    ok: true,
    indices: [1, 2, 4],
  });
  assert.equal(parsePageRanges("").ok, false);
  assert.equal(parsePageRanges("4-2").ok, false);
  assert.equal(parsePageRanges("0-2").ok, false);
  assert.equal(parsePageRanges("1-10", 5).ok, false);
  assert.equal(parsePageRanges("abc").ok, false);
});

test("convertTextCase handles all 7 modes accurately", () => {
  const sample = "hello world_from folio-app";
  assert.equal(convertTextCase(sample, "upper"), "HELLO WORLD_FROM FOLIO-APP");
  assert.equal(convertTextCase("HELLO WORLD", "lower"), "hello world");
  assert.equal(convertTextCase("hello world-app", "title"), "Hello World-App");
  assert.equal(convertTextCase("hELLO. wORLD! next line", "sentence"), "Hello. World! Next line");
  assert.equal(convertTextCase(sample, "camel"), "helloWorldFromFolioApp");
  assert.equal(convertTextCase("helloWorld from-Folio App", "snake"), "hello_world_from_folio_app");
  assert.equal(convertTextCase("helloWorld from_Folio App", "kebab"), "hello-world-from-folio-app");
});

test("formatJson supports pretty, minify, sortKeys, and invalid JSON errors", () => {
  const raw = '{"b": 2, "a": {"z": 1, "c": 3}}';
  const pretty = formatJson(raw, { mode: "pretty" });
  assert.equal(pretty.ok, true);
  assert.equal(pretty.output, '{\n  "b": 2,\n  "a": {\n    "z": 1,\n    "c": 3\n  }\n}');

  const minified = formatJson(raw, { mode: "minify", sortKeys: true });
  assert.equal(minified.ok, true);
  assert.equal(minified.output, '{"a":{"c":3,"z":1},"b":2}');

  const invalid = formatJson("{bad json}", { mode: "pretty" });
  assert.equal(invalid.ok, false);
  assert.ok(invalid.error.length > 0);
});

test("csvToJson and jsonToCsv round-trip cleanly including quoted fields", () => {
  const csv = 'name,role,note\nAda,Engineer,"builds, writes"\nGrace,Rear Admiral,"COBOL ""pioneer"""';
  const toJson = csvToJson(csv);
  assert.equal(toJson.ok, true);
  assert.equal(toJson.rows, 2);
  const parsed = JSON.parse(toJson.output);
  assert.deepEqual(parsed, [
    { name: "Ada", role: "Engineer", note: "builds, writes" },
    { name: "Grace", role: "Rear Admiral", note: 'COBOL "pioneer"' },
  ]);

  const backToCsv = jsonToCsv(toJson.output);
  assert.equal(backToCsv.ok, true);
  assert.equal(backToCsv.rows, 2);
  assert.equal(backToCsv.output, csv);

  assert.equal(jsonToCsv('{"not":"an array"}').ok, false);
  assert.equal(csvToJson("").ok, false);
});

test("shortcutAction maps Cmd+Shift+T to document-tools", () => {
  assert.equal(shortcutAction({ key: "t", metaKey: true, shiftKey: true }), "document-tools");
  assert.equal(shortcutAction({ key: "T", metaKey: true, shiftKey: true }), "document-tools");
});

test("PII matches spans once per category, including formatted numbers and literal terms", async () => {
  const { findPii } = await import("../src/lib/pdfPii.ts");
  const text = "a.b+tag@example.org, (212) 555-0198, +44 20 7946 0958, 4111 1111 1111 1111, 123-45-6789, 192.0.2.42, A+B, a+b";
  assert.deepEqual(findPii(text, ["a+b", "A+B"]).map(m => [m.category, text.slice(m.start, m.end)]), [
    ["Email", "a.b+tag@example.org"], ["Phone", "(212) 555-0198"], ["Phone", "+44 20 7946 0958"],
    ["Credit Card", "4111 1111 1111 1111"], ["SSN", "123-45-6789"], ["IPv4", "192.0.2.42"],
    ["Custom", "A+B"], ["Custom", "a+b"]
  ]);
});

test("PII respects card boundaries, invalid octets and SSN formatting", async () => {
  const { findPii } = await import("../src/lib/pdfPii.ts");
  assert.deepEqual(findPii("256.1.1.1, 123456789, 12345678901234567890, 123456789012"), []);
  assert.deepEqual(findPii("1234567890123, 1234567890123456789").map(m => m.category), ["Credit Card", "Credit Card"]);
});

test("PII counts a split address once and covers both text items", async () => {
  const { scanTextItems } = await import("../src/lib/pdfPii.ts");
  const result = scanTextItems([{str:"user@"}, {str:"example.com", hasEOL:true}, {str:"public"}], []);
  assert.equal(result.counts.Email, 1);
  assert.deepEqual([...result.indices], [0, 1]);
});

test("PII distinguishes adjacent numbers and does not count an SSN as part of a card", async () => {
  const { findPii } = await import("../src/lib/pdfPii.ts");
  const text = "212-555-0123 123-45-6789 4111-1111-1111-1111";
  assert.deepEqual(findPii(text).map(m => m.category), ["Phone", "SSN", "Credit Card"]);
  assert.deepEqual(findPii("+1 (415) 555-0130, +442079460958, +91 98765 43210").map(m => m.category),
    ["Phone", "Phone", "Phone"]);
});

test("PII rejects out-of-range IP segments and finds unformatted and spaced cards", async () => {
  const { findPii } = await import("../src/lib/pdfPii.ts");
  const text = "0.0.0.0, 255.255.255.255, 256.255.0.0, 1234 5678 9012 3456 789, 1234567890123456";
  assert.deepEqual(findPii(text).map(m => m.category), ["IPv4", "IPv4", "Credit Card", "Credit Card"]);
});

test("PII separates phone and card columns and rejects 20 grouped digits", async () => {
  const { findPii } = await import("../src/lib/pdfPii.ts");
  const line = "+44 20 7946 0958 4111 1111 1111 1111";
  assert.deepEqual(findPii(line).map(m => [m.category, line.slice(m.start, m.end)]),
    [["Phone", "+44 20 7946 0958"], ["Credit Card", "4111 1111 1111 1111"]]);
  assert.deepEqual(findPii("1234 5678 9012 3456 7890"), []);
});

const paper = { docId: "p", fileName: "paper.pdf", kind: "pdf", pages: ["Abstract", "   ", "Sparse matrix"] };

test("PDF citations count empty pages without indexing them", () => {
  const chunks = buildIndex([paper]);
  assert.deepEqual(chunks.map(c => c.citation.page), [1, 3]);
  assert.deepEqual(queryIndex(chunks, "matrix")[0].citation,
    { docId: "p", fileName: "paper.pdf", label: "p. 3", page: 3 });
});

test("Markdown and DOCX headings preserve preambles and duplicate titles", () => {
  for (const kind of ["markdown", "docx"]) {
    const chunks = buildIndex([{ docId: "m", fileName: "Notes", kind, blocks: [
      { text: "Introduction" }, { text: "Setup", headingId: "setup" }, { text: "Local install" },
      { text: "Setup", headingId: "setup-2" }, { text: "Remote deployment" },
    ] }]);
    assert.equal(chunks.length, 3);
    assert.equal(chunks[0].citation.headingId, undefined);
    const hit = queryIndex(chunks, "deployment")[0];
    assert.equal(hit.citation.headingId, "setup-2");
    assert.equal(hit.citation.headingText, "Setup");
    assert.equal(hit.citation.label, "Section");
    assert.doesNotMatch(hit.snippet, /Local/);
  }
});

test("PPTX uses zero-based slide targets and human slide numbers", () => {
  const chunks = buildIndex([{ docId: "d", fileName: "Deck.pptx", kind: "pptx", slides: ["", "Costs", "Profit"] }]);
  const hit = queryIndex(chunks, "profit")[0];
  assert.equal(hit.citation.slideIndex, 2);
  assert.equal(hit.citation.label, "Slide 3");
});

test("sheet chunks retain workbook targets across long sheets and CSV headers", () => {
  const chunks = buildIndex([{ docId: "x", fileName: "Books.xlsx", kind: "tabular", sheets: [
    { name: "Sales", text: "Budget" }, { name: "Payroll", text: "salary ".repeat(1500) + "bonus" }
  ] }, { docId: "c", fileName: "names.csv", kind: "tabular", sheets: [{ name: "names.csv", text: "surname" }] }]);
  const hit = queryIndex(chunks, "bonus")[0];
  assert.equal(hit.citation.sheetName, "Payroll");
  assert.equal(hit.citation.label, "Sheet");
  assert.match(hit.snippet, /bonus/);
  assert.ok(hit.snippet.length <= 320);
  assert.equal(queryIndex(chunks, "surname")[0].citation.docId, "c");
});

test("TF-IDF favors rare words and cosine rewards focused excerpts", () => {
  const chunks = buildIndex([{ ...paper, pages: ["reports", "reports", "reports", "neutrino", "neutrino galaxy star"] }]);
  assert.equal(queryIndex(chunks, "Which reports discuss neutrino?")[0].citation.page, 4);
  assert.deepEqual(queryIndex(chunks, "neutrino").map(c => c.citation.page), [4, 5]);
  assert.deepEqual(queryIndex(chunks, "missing"), []);
  assert.deepEqual(queryIndex(chunks, "  ?!"), []);
  assert.deepEqual(queryIndex(chunks, "reports", 0), []);
});

test("exact phrase wins a bag-of-words tie, with Unicode and top K", () => {
  const chunks = buildIndex([{ ...paper, pages: ["budget café", "CAFÉ budget", ...Array(8).fill("budget")] }]);
  assert.equal(queryIndex(chunks, "café budget", 1)[0].citation.page, 2);
  assert.equal(queryIndex(chunks, "budget").length, 5);
});

test("current, open and canvas restrict sources before extraction", () => {
  const tabs = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(selectScope(tabs, "current", "b", ["a"]), [tabs[1]]);
  assert.deepEqual(selectScope(tabs, "current", "missing", []), []);
  assert.deepEqual(selectScope(tabs, "open", "b", ["a"]), tabs);
  assert.deepEqual(selectScope(tabs, "canvas", "b", ["c", "a"]), [tabs[0], tabs[2]]);
  assert.deepEqual(selectScope(tabs, "canvas", "b", []), tabs);
});

test("Cmd+Shift+J maps to Document Chat", () => {
  assert.equal(shortcutAction({ key: "J", metaKey: true, shiftKey: true }), "document-chat");
});

test("grounding uses ranked snippets only and validates model references", () => {
  const hits = queryIndex(buildIndex([{ ...paper, docId: "private-session-id" }]), "sparse abstract matrix");
  const prompt = groundedPrompt("What matches?", hits);
  assert.match(prompt, /\[1\] paper.pdf · p. 3\nSparse matrix/);
  assert.match(prompt, /\[2\] paper.pdf · p. 1\nAbstract/);
  assert.doesNotMatch(prompt, /private-session-id/);
  assert.deepEqual(citedSources("See [2] and [2], ignore [0] or [99]", hits), [2]);
  assert.deepEqual(citedSources("No numbered claims", hits), []);
});

test("cosine uses a normalized query and unit length passage vectors", () => {
  const chunks = buildIndex([{ ...paper, pages: ["alpha beta", "alpha", "beta"] }]);
  const [first, second] = queryIndex(chunks, "alpha");
  assert.equal(first.citation.page, 2);
  assert.equal(first.score, 1);
  assert.ok(Math.abs(second.score - Math.SQRT1_2) < 1e-9);
});

test("a CSV chip does not repeat the filename when it is also the sheet name", () => {
  assert.equal(citationLabel({ fileName: "sales.csv", sheetName: "sales.csv", label: "Sheet" }), "sales.csv · Sheet");
});

import { layoutJson, replaceJsonLeaf, parseJsonWithLocation, sortJsonKeys, filterJsonTree, validateJsonSchema, jsonToYaml, yamlToJson } from "../src/lib/jsonTools.ts";

test("JSON errors have precise UTF-16 offsets and one-based locations", () => {
  assert.deepEqual(parseJsonWithLocation("null"), { ok: true, value: null });
  for (const [raw, line, column, offset] of [
    ['{\r\n  "a": ]}', 2, 8, 10], ["[1,]", 1, 4, 3], ['{"a":\n', 2, 1, 6],
    ['["😃", ?]', 1, 8, 7], ['{"a" 1}', 1, 6, 5], ['"bad\\q"', 1, 6, 5],
    ["tru", 1, 4, 3], ["[falseX]", 1, 7, 6], ["[1.]", 1, 4, 3],
    ['true false', 1, 6, 5], ['{"a":01}', 1, 7, 6], ["", 1, 1, 0],
  ]) {
    const result = parseJsonWithLocation(raw);
    assert.equal(result.ok, false, raw);
    assert.deepEqual([result.line, result.column, result.offset], [line, column, offset], raw);
    assert.ok(result.message.length);
  }
});

test("deep JSON sorting and filtering preserve inputs and special keys", () => {
  const input = JSON.parse('{"z":[{"b":true,"a":null},{"a":"Hello"}],"__proto__":1}');
  assert.equal(JSON.stringify(sortJsonKeys(input, "asc")), '{"__proto__":1,"z":[{"a":null,"b":true},{"a":"Hello"}]}');
  assert.equal(JSON.stringify(sortJsonKeys(input, "desc")), JSON.stringify(input));
  assert.deepEqual(filterJsonTree(input, "HELL"), { z: [{ a: "Hello" }] });
  assert.deepEqual(filterJsonTree(input, "NULL"), { z: [{ a: null }] });
  assert.deepEqual(filterJsonTree(input, "z"), { z: input.z });
  assert.deepEqual(filterJsonTree(input, "missing"), {});
  assert.equal(filterJsonTree(input, " "), input);
  assert.deepEqual(Object.keys(input.z[0]), ["b", "a"]);
});

test("schema checks nested arrays, properties and precise JSONPaths", () => {
  const schema = { type: "object", required: ["name"], additionalProperties: false, properties: {
    name: { type: "string", minLength: 2, maxLength: 5, pattern: "^[A-Z]" },
    "a.b": { type: "array", minItems: 1, maxItems: 2, items: { type: "integer", minimum: 1, maximum: 5 } },
    tag: { enum: ["a", "b"] }, data: { const: { a: 1, b: 2 } },
  } };
  const paths = data => validateJsonSchema(data, schema).map(e => e.path);
  assert.deepEqual(paths({ name: "Ada", "a.b": [1, 5], tag: "b", data: { b: 2, a: 1 } }), []);
  assert.deepEqual(paths({ "a.b": [0, 6, 2.5], extra: 1, tag: "c", data: null }),
    ["$.name", '$["a.b"]', '$["a.b"][0]', '$["a.b"][1]', '$["a.b"][2]', "$.extra", "$.tag", "$.data"]);
  assert.deepEqual(paths({ name: "x", "a.b": [] }), ["$.name", "$.name", '$["a.b"]']);
  assert.deepEqual(paths({ name: "Lengthy" }), ["$.name"]);
  assert.deepEqual(validateJsonSchema("😃", { maxLength: 1 }), []);
  assert.deepEqual(validateJsonSchema(null, { type: ["string", "null"] }), []);
  assert.equal(validateJsonSchema("s", { pattern: "[" }).length, 1);
  assert.equal(validateJsonSchema({ constructor: 1 }, { additionalProperties: false }).length, 1);
  assert.equal(validateJsonSchema(1, false).length, 1);
});

test("YAML handles nested records, scalar types, multiline strings and rejects aliases", () => {
  const data = { nested: [{ text: "line one\nline two\n", a: [-2.5, true, false, null, "true", "001", "a: b", "#", ""] }], empty: {}, list: [] };
  assert.deepEqual(yamlToJson(jsonToYaml(data)), data);
  assert.deepEqual(yamlToJson("rows:\n  - name: Ada\n    memo: |-\n      one\n      two"), { rows: [{ name: "Ada", memo: "one\ntwo" }] });
  assert.throws(() => yamlToJson("a: ["));
  assert.throws(() => yamlToJson("x: &x [*x]"));
});

test("tree edits and formatting preserve large integers and string contents", () => {
  const raw = '{"id":9007199254740993, "a":[ {}, "x : [" ]} ';
  const edited = replaceJsonLeaf(raw, ["a", 1], '"y"');
  assert.equal(edited, raw.replace("x : [", "y"));
  assert.equal(layoutJson(layoutJson(raw, true), false), '{"id":9007199254740993,"a":[{},"x : ["]}');
});

test("table conversions retain prototype-like columns without inherited data", () => {
  const rows = csvToJson("__proto__,constructor\nA,B");
  assert.equal(rows.ok, true);
  assert.equal(JSON.parse(rows.output)[0].__proto__, "A");
  assert.equal(jsonToCsv('[{"constructor":"A"},{}]').output, "constructor\nA\n");
  assert.equal(formatJson('{"__proto__":"ok"}', { mode: "minify", sortKeys: true }).output, '{"__proto__":"ok"}');
});

test("PDF tools can read geometry and fonts across WebKit stream chunks", async () => {
  const { readPageContent } = await import("../src/lib/pdfText.ts");
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue({ items: [{ str: "a" }], styles: { x: { ascent: 1 } } });
      controller.enqueue({ items: [{ str: "b" }], styles: { y: { descent: -1 } } });
      controller.close();
    },
  });
  Object.defineProperty(stream, Symbol.asyncIterator, { value: undefined });
  const content = await readPageContent(stream);
  assert.equal(content.items.length, 2);
  assert.equal(content.styles.x.ascent, 1);
  assert.equal(content.styles.y.descent, -1);
  assert.equal(stream.locked, false);
});

test("a huge PDF range cannot lock the UI before document bounds are known", () => {
  assert.equal(parsePageRanges("1-100001").ok, false);
});

test("duplicate JSON keys edit the same last occurrence JavaScript displays", () => {
  assert.equal(replaceJsonLeaf('{"a":{"b":1},"a":{"b":2}}', ["a","b"], "3"), '{"a":{"b":1},"a":{"b":3}}');
});

test("schema validation discloses unsupported constraints and invalid schemas", () => {
  assert.match(validateJsonSchema([], { items: { $ref: "#/$defs/sample" } })[0].message, /Unsupported/);
  assert.match(validateJsonSchema([], { uniqueItems: true })[0].message, /Unsupported/);
  assert.ok(validateJsonSchema({}, { required: 1 }).length);
  assert.equal(validateJsonSchema(1, { $schema: "https://json-schema.org/draft/2020-12/schema", title: "N", type: "integer" }).length, 0);
});

test("annotations CRUD, history, sidecar storage, and JSON/Markdown export work", async () => {
  const {
    addAnnotation,
    createAnnotationHistory,
    filterAnnotations,
    formatAnnotationsMarkdown,
    loadSidecarAnnotations,
    parseAnnotationsJson,
    pushAnnotationHistory,
    redoAnnotationHistory,
    removeAnnotation,
    saveSidecarAnnotations,
    serializeAnnotationsJson,
    undoAnnotationHistory,
    updateAnnotation,
  } = await import("../src/lib/annotations.ts");

  const a1 = {
    id: "ann-1",
    type: "highlight",
    page: 1,
    color: "#D2FC59",
    rect: { x: 0.1, y: 0.2, width: 0.4, height: 0.05 },
    text: "Key finding",
    createdAt: "2027-01-01T00:00:00.000Z",
  };
  const a2 = {
    id: "ann-2",
    type: "note",
    page: 2,
    color: "#3760F9",
    rect: { x: 0.5, y: 0.3, width: 0.05, height: 0.05 },
    comment: "Follow up",
    createdAt: "2027-01-01T00:01:00.000Z",
  };

  let list = addAnnotation([], a1);
  list = addAnnotation(list, a2);
  assert.equal(list.length, 2);
  assert.equal(filterAnnotations(list, "all").length, 2);
  assert.equal(filterAnnotations(list, "highlight").length, 1);
  assert.equal(filterAnnotations(list, "note")[0].id, "ann-2");

  const updated = updateAnnotation(list, "ann-2", { comment: "Updated comment" });
  assert.equal(updated[1].comment, "Updated comment");
  assert.equal(removeAnnotation(updated, "ann-1").length, 1);

  let hist = createAnnotationHistory([]);
  hist = pushAnnotationHistory(hist, [a1]);
  hist = pushAnnotationHistory(hist, [a1, a2]);
  assert.equal(hist.present.length, 2);
  hist = undoAnnotationHistory(hist);
  assert.equal(hist.present.length, 1);
  hist = redoAnnotationHistory(hist);
  assert.equal(hist.present.length, 2);

  const mem = new Map();
  const fakeStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, v); },
    removeItem: (k) => { mem.delete(k); },
  };
  assert.equal(saveSidecarAnnotations("/tmp/notes.md", list, fakeStorage), true);
  assert.equal(loadSidecarAnnotations("/tmp/notes.md", fakeStorage).length, 2);
  assert.equal(saveSidecarAnnotations("/tmp/notes.md", [], fakeStorage), true);
  assert.equal(loadSidecarAnnotations("/tmp/notes.md", fakeStorage).length, 0);

  const json = serializeAnnotationsJson("notes.md", list, "/tmp/notes.md");
  const parsed = parseAnnotationsJson(json);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].text, "Key finding");
  assert.throws(() => parseAnnotationsJson('{"bad":true}'));

  const md = formatAnnotationsMarkdown("notes.md", list);
  assert.ok(md.includes("# Annotations: notes.md"));
  assert.ok(md.includes("Key finding"));
  assert.ok(md.includes("Follow up"));
  assert.equal(md.includes("\u2014"), false);
});

test("burnPdfAnnotations writes standard PDF annotation dictionaries and appearance streams", async () => {
  const { PDFDocument, PDFName, PDFArray } = await import("pdf-lib");
  const { burnPdfAnnotations } = await import("../src/lib/annotations.ts");

  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  const baseBytes = new Uint8Array(await doc.save());

  const anns = [
    { id: "h1", type: "highlight", page: 1, color: "#D2FC59", rect: { x: 0.1, y: 0.1, width: 0.3, height: 0.04 }, text: "Hi", createdAt: "2027-01-01T00:00:00Z" },
    { id: "u1", type: "underline", page: 1, color: "#3760F9", rect: { x: 0.1, y: 0.2, width: 0.3, height: 0.03 }, createdAt: "2027-01-01T00:00:00Z" },
    { id: "s1", type: "strike", page: 1, color: "#DC2626", rect: { x: 0.1, y: 0.3, width: 0.3, height: 0.03 }, createdAt: "2027-01-01T00:00:00Z" },
    { id: "n1", type: "note", page: 1, color: "#D2FC59", rect: { x: 0.5, y: 0.1, width: 0.04, height: 0.04 }, comment: "Check", createdAt: "2027-01-01T00:00:00Z" },
    { id: "f1", type: "freetext", page: 1, color: "#17161B", rect: { x: 0.5, y: 0.2, width: 0.25, height: 0.05 }, text: "Free note", createdAt: "2027-01-01T00:00:00Z" },
    { id: "r1", type: "shape", shapeKind: "rect", page: 1, color: "#3760F9", rect: { x: 0.1, y: 0.4, width: 0.2, height: 0.1 }, createdAt: "2027-01-01T00:00:00Z" },
    { id: "a1", type: "shape", shapeKind: "arrow", page: 1, color: "#17161B", rect: { x: 0.4, y: 0.4, width: 0.2, height: 0.1 }, createdAt: "2027-01-01T00:00:00Z" },
    { id: "i1", type: "ink", page: 1, color: "#3760F9", rect: { x: 0.1, y: 0.6, width: 0.2, height: 0.1 }, points: [{ x: 0.1, y: 0.6 }, { x: 0.2, y: 0.65 }, { x: 0.3, y: 0.7 }], createdAt: "2027-01-01T00:00:00Z" },
  ];

  const outBytes = await burnPdfAnnotations(baseBytes, anns);
  const reloaded = await PDFDocument.load(outBytes);
  const page = reloaded.getPage(0);
  const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  assert.ok(annots, "Expected /Annots array on page");
  assert.equal(annots.size(), anns.length);

  const subtypes = [];
  for (let i = 0; i < annots.size(); i += 1) {
    const dict = reloaded.context.lookup(annots.get(i));
    subtypes.push(dict.get(PDFName.of("Subtype")).toString());
    assert.ok(dict.get(PDFName.of("AP")), "Expected appearance stream /AP on annotation");
  }
  assert.deepEqual(subtypes, [
    "/Highlight",
    "/Underline",
    "/StrikeOut",
    "/Text",
    "/FreeText",
    "/Square",
    "/Line",
    "/Ink",
  ]);
});

test("copyForAi builds clean contextual Markdown and external AI URLs", async () => {
  const { buildDocumentMarkdownForAi, buildExternalAiUrl, buildSelectionMarkdown } = await import("../src/lib/copyForAi.ts");
  const selMd = buildSelectionMarkdown({
    fileName: "spec.pdf",
    filePath: "/docs/spec.pdf",
    docKind: "pdf",
    contextLabel: "Page 3",
    selectedText: "Line one\nLine two",
  });
  assert.ok(selMd.includes("spec.pdf / Page 3"));
  assert.ok(selMd.includes("> Line one"));
  assert.ok(selMd.includes("> Line two"));
  assert.equal(selMd.includes("\u2014"), false);

  const docMd = buildDocumentMarkdownForAi({
    fileName: "README.md",
    docKind: "markdown",
    content: "A".repeat(120),
    maxChars: 50,
  });
  assert.ok(docMd.includes("# README.md"));
  assert.ok(docMd.includes("truncated at 50 characters"));

  assert.ok(buildExternalAiUrl("chatgpt", "Summarize").startsWith("https://chatgpt.com/?q=Summarize"));
  assert.ok(buildExternalAiUrl("claude", "Summarize").startsWith("https://claude.ai/new?q=Summarize"));
});

test("pdfESign computes SHA-256, flattens fields, and appends audit trail only in fill-and-sign mode", async () => {
  const { PDFDocument } = await import("pdf-lib");
  const {
    applyESignAndAuditTrail,
    computeSha256Hex,
    deriveInitials,
    ESIGN_LEGAL_NOTICE,
    formatFieldSummary,
  } = await import("../src/lib/pdfESign.ts");

  assert.equal(deriveInitials("Ada Lovelace"), "AL");
  assert.equal(deriveInitials("Grace"), "GR");

  const doc = await PDFDocument.create();
  doc.addPage([612, 792]);
  const baseBytes = new Uint8Array(await doc.save());
  const expectedHash = await computeSha256Hex(baseBytes);
  assert.match(expectedHash, /^[0-9a-f]{64}$/);

  const fields = [
    { id: "f1", type: "signature", page: 1, x: 0.1, y: 0.7, width: 0.3, height: 0.08, label: "Signer" },
    { id: "f2", type: "initials", page: 1, x: 0.5, y: 0.7, width: 0.1, height: 0.05 },
    { id: "f3", type: "date", page: 1, x: 0.65, y: 0.7, width: 0.2, height: 0.04 },
    { id: "f4", type: "text", page: 1, x: 0.1, y: 0.8, width: 0.3, height: 0.04, value: "CTO" },
    { id: "f5", type: "checkbox", page: 1, x: 0.45, y: 0.8, width: 0.04, height: 0.04, checked: true },
  ];
  assert.ok(formatFieldSummary(fields).includes("Signature: 1"));

  const signed = await applyESignAndAuditTrail({
    pdfBytes: baseBytes,
    fileName: "agreement.pdf",
    signerName: "Ada Lovelace",
    signerEmail: "ada@example.com",
    mode: "fill-and-sign",
    fields,
    signedAt: new Date("2027-01-01T12:00:00.000Z"),
  });
  assert.equal(signed.sha256, expectedHash);
  assert.equal(signed.auditPageAppended, true);
  assert.equal(signed.fieldCount, 5);
  const signedDoc = await PDFDocument.load(signed.bytes);
  assert.equal(signedDoc.getPageCount(), 2);
  assert.equal(ESIGN_LEGAL_NOTICE.includes("not a CA-issued PAdES or AATL"), true);
  assert.equal(ESIGN_LEGAL_NOTICE.includes("\u2014"), false);

  const prepared = await applyESignAndAuditTrail({
    pdfBytes: baseBytes,
    fileName: "agreement.pdf",
    signerName: "",
    mode: "prepare-request",
    fields: [{ id: "p1", type: "request-placeholder", page: 1, x: 0.1, y: 0.7, width: 0.3, height: 0.08, label: "Sign Here" }],
  });
  assert.equal(prepared.auditPageAppended, false);
  const preparedDoc = await PDFDocument.load(prepared.bytes);
  assert.equal(preparedDoc.getPageCount(), 1);
});

test("workspaceGroups handles create/rename/delete, move, pin, tags, persistence, and format filters", async () => {
  const {
    addFileTag,
    addFileToGroup,
    createEmptyWorkspaceGroupsState,
    createGroup,
    deleteGroup,
    getFileTags,
    getGroupsForFile,
    isFilePinned,
    loadWorkspaceGroups,
    matchesFormatFilter,
    moveFileBetweenGroups,
    removeFileTag,
    renameGroup,
    saveWorkspaceGroups,
    sortWithPinnedFirst,
    togglePinFile,
    WORKSPACE_GROUPS_STORAGE_KEY,
  } = await import("../src/lib/workspaceGroups.ts");

  const mem = new Map();
  const storage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
  };

  let state = createEmptyWorkspaceGroupsState();
  const created1 = createGroup(state, "  Q1 Launch  ");
  state = created1.state;
  const g1 = created1.group;
  assert.ok(g1);
  assert.equal(g1.name, "Q1 Launch");

  const created2 = createGroup(state, "Contracts");
  state = created2.state;
  const g2 = created2.group;
  assert.ok(g2);

  state = renameGroup(state, g1.id, "Q1 Launch Plan");
  assert.equal(state.groups.find((g) => g.id === g1.id)?.name, "Q1 Launch Plan");

  const pA = "/docs/brief.md";
  const pB = "/docs/nda.pdf";
  state = addFileToGroup(state, g1.id, pA);
  state = addFileToGroup(state, g1.id, pA);
  state = addFileToGroup(state, g1.id, pB);
  assert.deepEqual(state.groups.find((g) => g.id === g1.id)?.filePaths, [pA, pB]);

  state = moveFileBetweenGroups(state, g1.id, g2.id, pB);
  assert.deepEqual(state.groups.find((g) => g.id === g1.id)?.filePaths, [pA]);
  assert.deepEqual(state.groups.find((g) => g.id === g2.id)?.filePaths, [pB]);
  assert.deepEqual(getGroupsForFile(state, pB).map((g) => g.id), [g2.id]);

  state = togglePinFile(state, pB);
  assert.equal(isFilePinned(state, pB), true);
  assert.equal(isFilePinned(state, pA), false);
  const sorted = sortWithPinnedFirst(
    [{ path: pA }, { path: pB }, { path: null }],
    state.pinnedPaths
  );
  assert.deepEqual(sorted.map((x) => x.path), [pB, pA, null]);

  state = addFileTag(state, pA, "#Urgent Review");
  state = addFileTag(state, pA, "v2");
  state = addFileTag(state, pA, "V2");
  assert.deepEqual(getFileTags(state, pA), ["urgent-review", "v2"]);
  state = removeFileTag(state, pA, "v2");
  assert.deepEqual(getFileTags(state, pA), ["urgent-review"]);

  saveWorkspaceGroups(state, storage);
  assert.ok(mem.has(WORKSPACE_GROUPS_STORAGE_KEY));
  const reloaded = loadWorkspaceGroups(storage);
  assert.equal(reloaded.groups.length, 2);
  assert.equal(isFilePinned(reloaded, pB), true);
  assert.deepEqual(getFileTags(reloaded, pA), ["urgent-review"]);

  state = deleteGroup(state, g2.id);
  assert.equal(state.groups.length, 1);

  assert.equal(matchesFormatFilter("MD", "All"), true);
  assert.equal(matchesFormatFilter("MD", "MD"), true);
  assert.equal(matchesFormatFilter("TSV", "CSV"), true);
  assert.equal(matchesFormatFilter("ZIP", "ZIP"), true);
  assert.equal(matchesFormatFilter("PDF", "DOCX"), false);
});

test("buildLocalSummary produces concise local summaries without em dashes", async () => {
  const { buildLocalSummary } = await import("../src/lib/fileSummary.ts");
  const summary = buildLocalSummary({
    metadata: {
      docId: "d1",
      fileName: "plan.md",
      sizeBytes: 240,
      kind: "markdown",
      sheets: [],
      headings: [
        { level: 1, text: "Roadmap", id: "roadmap" },
        { level: 2, text: "Milestones", id: "milestones" },
      ],
      hasMedia: false,
    },
    initial: {
      kind: "markdown",
      html: "<h1>Roadmap</h1><p>Quarterly delivery goals.</p>",
      rawMarkdown: "# Roadmap\nQuarterly delivery goals.\n## Milestones\nLaunch beta release.\n",
      headings: [
        { level: 1, text: "Roadmap", id: "roadmap" },
        { level: 2, text: "Milestones", id: "milestones" },
      ],
    },
  });
  assert.ok(summary.headline.includes("Markdown document"));
  assert.deepEqual(summary.keyHeadings, ["Roadmap", "Milestones"]);
  assert.ok((summary.wordCount ?? 0) > 4);
  assert.equal(summary.headline.includes("\u2014"), false);
  assert.equal(summary.excerpt.includes("\u2014"), false);
});

test("shortcutAction maps Cmd+Option+0 to toggle-inspector", () => {
  assert.equal(
    shortcutAction({ key: "0", metaKey: true, altKey: true }),
    "toggle-inspector"
  );
  assert.equal(
    shortcutAction({ key: "º", code: "Digit0", metaKey: true, altKey: true }),
    "toggle-inspector"
  );
});

test("renderMarkdownPreviewHtml preserves task lists, highlights, underline, sub, and sup", () => {
  const html = renderMarkdownPreviewHtml(
    "This is ==highlighted==, <u>underlined</u>, H<sub>2</sub>O, and x<sup>2</sup>.\n\n- [ ] Todo item\n- [x] Done item"
  );
  assert.ok(html.includes("<mark>highlighted</mark>"));
  assert.ok(html.includes("<u>underlined</u>"));
  assert.ok(html.includes("<sub>2</sub>"));
  assert.ok(html.includes("<sup>2</sup>"));
  assert.ok(html.includes('data-type="taskList"'));
  assert.ok(html.includes('data-checked="false"'));
  assert.ok(html.includes('data-checked="true"'));
});

test("cleanPastedHtml strips Office tags and comments cleanly", async () => {
  const { cleanPastedHtml } = await import("../src/lib/smartPaste.ts");
  const dirty =
    '<!-- StartFragment --><!--[if gte mso 9]><xml></xml><![endif]--><p class="MsoNormal"><o:p>Hello</o:p></p><!-- EndFragment -->';
  const cleaned = cleanPastedHtml(dirty);
  assert.equal(cleaned.includes("<o:p>"), false);
  assert.equal(cleaned.includes("MsoNormal"), false);
  assert.equal(cleaned.includes("<!--"), false);
  assert.ok(cleaned.includes("Hello"));
});

test("CSS keeps document content selectable and chrome non-selectable in WebKit", async () => {
  const fs = await import("node:fs");
  const appCss = fs.readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
  const jsonCss = fs.readFileSync(new URL("../src/styles/json.css", import.meta.url), "utf8");

  const blocks = (css) => {
    const out = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(css))) {
      out.push({
        selectors: m[1].split(",").map((s) => s.trim()).filter(Boolean),
        body: m[2],
      });
    }
    return out;
  };

  const hasDecl = (body, prop, value) =>
    new RegExp(`(^|;)\\s*${prop}\\s*:\\s*${value}\\s*(;|\\s*$)`, "m").test(body);

  const appBlocks = blocks(appCss);
  for (const container of [".tab-panel", ".doc-shell", ".doc-canvas", ".mode-stage"]) {
    const disabled = appBlocks.some(
      (b) =>
        b.selectors.includes(container) &&
        (hasDecl(b.body, "user-select", "none") ||
          hasDecl(b.body, "-webkit-user-select", "none"))
    );
    assert.equal(disabled, false, `${container} must not set user-select: none`);
  }

  for (const sel of [
    ".doc-prose",
    ".markdown-prose",
    ".docx-page",
    ".tiptap-canvas",
    ".ProseMirror",
    ".md-raw-textarea",
    ".pdf-text-layer",
    ".pdf-text-layer span",
    ".cell:not(.row-num):not(.tabular-header-cell):not(.tabular-col-filter-cell)",
    ".pptx-textbox",
    ".pptx-table",
    ".zip-table td",
  ]) {
    const enabled = appBlocks.some(
      (b) =>
        b.selectors.includes(sel) &&
        hasDecl(b.body, "user-select", "text") &&
        hasDecl(b.body, "-webkit-user-select", "text")
    );
    assert.equal(enabled, true, `${sel} must set user-select: text and -webkit-user-select: text`);
  }

  for (const chrome of [".toolbar", ".tab-strip", ".sidebar", ".doc-stats-bar", ".doc-header-meta-bar", ".page-ai-actions", ".selection-action-bar", ".row-num", ".tabular-header-cell"]) {
    const locked = appBlocks.some(
      (b) =>
        b.selectors.includes(chrome) &&
        hasDecl(b.body, "user-select", "none") &&
        hasDecl(b.body, "-webkit-user-select", "none")
    );
    assert.equal(locked, true, `${chrome} must stay non-selectable chrome`);
  }

  const jsonBlocks = blocks(jsonCss);
  for (const sel of [".json-raw", ".json-tree", ".json-row .json-key", ".json-row .json-leaf"]) {
    const enabled = jsonBlocks.some(
      (b) =>
        b.selectors.includes(sel) &&
        hasDecl(b.body, "user-select", "text") &&
        hasDecl(b.body, "-webkit-user-select", "text")
    );
    assert.equal(enabled, true, `${sel} must be selectable in WebKit`);
  }
});

test("copyTextToClipboard falls back to execCommand when navigator.clipboard rejects", async () => {
  const { copyTextToClipboard } = await import("../src/lib/clipboard.ts");
  const prevNavigator = globalThis.navigator;
  const prevDocument = globalThis.document;
  const prevWindow = globalThis.window;
  const prevHTMLElement = globalThis.HTMLElement;

  let copiedValue = "";
  let removed = false;
  let restoredRange = false;
  const fakeRange = { cloneRange: () => fakeRange };
  const fakeSel = {
    rangeCount: 1,
    getRangeAt: () => fakeRange,
    removeAllRanges: () => {},
    addRange: (r) => {
      if (r === fakeRange) restoredRange = true;
    },
  };
  const fakeTextarea = {
    value: "",
    style: {},
    setAttribute: () => {},
    focus: () => {},
    select: () => {},
    setSelectionRange: () => {},
    remove: () => {
      removed = true;
    },
  };

  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      clipboard: {
        writeText: async () => {
          throw new Error("NotAllowedError");
        },
      },
    },
  });
  Object.defineProperty(globalThis, "HTMLElement", {
    configurable: true,
    value: class FakeHTMLElement {},
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { getSelection: () => fakeSel },
  });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      activeElement: null,
      body: { appendChild: () => {} },
      createElement: () => fakeTextarea,
      execCommand: (cmd) => {
        if (cmd === "copy") {
          copiedValue = fakeTextarea.value;
          return true;
        }
        return false;
      },
    },
  });

  try {
    await copyTextToClipboard("hello folio");
    assert.equal(copiedValue, "hello folio");
    assert.equal(removed, true);
    assert.equal(restoredRange, true);

    globalThis.document.execCommand = () => false;
    await assert.rejects(() => copyTextToClipboard("fail case"), /Copy command failed/);
  } finally {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: prevNavigator });
    Object.defineProperty(globalThis, "document", { configurable: true, value: prevDocument });
    Object.defineProperty(globalThis, "window", { configurable: true, value: prevWindow });
    Object.defineProperty(globalThis, "HTMLElement", { configurable: true, value: prevHTMLElement });
  }
});

test("lazyLowlight does not throw when global highlight.js registers rust before lazy load", async () => {
  const { default: hljs } = await import("highlight.js/lib/core");
  const { default: rust } = await import("highlight.js/lib/languages/rust");
  const { default: CodeBlockLowlight } = await import("@tiptap/extension-code-block-lowlight");
  const { Schema } = await import("@tiptap/pm/model");
  const { EditorState } = await import("@tiptap/pm/state");
  const { lazyLowlight, ensureLanguageLoaded } = await import("../src/lib/lowlightLazy.ts");

  hljs.registerLanguage("rust", rust);
  assert.equal(Boolean(hljs.getLanguage("rust")), true);
  assert.equal(lazyLowlight.registered("rust"), false);

  const emptyResult = lazyLowlight.highlight("rust", "pub fn open() {}");
  assert.equal(emptyResult.type, "root");
  assert.deepEqual(emptyResult.children, []);

  const plugins = CodeBlockLowlight.config.addProseMirrorPlugins.call({
    name: "codeBlock",
    options: { lowlight: lazyLowlight, defaultLanguage: null },
    parent: () => [],
  });
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      text: { group: "inline" },
      paragraph: { group: "block", content: "inline*", toDOM: () => ["p", 0] },
      codeBlock: {
        group: "block",
        content: "text*",
        marks: "",
        code: true,
        defining: true,
        attrs: { language: { default: null } },
        toDOM: () => ["pre", ["code", 0]],
      },
    },
  });
  const doc = schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "codeBlock",
        attrs: { language: "rust" },
        content: [{ type: "text", text: "pub fn open() { let x = 1; }" }],
      },
    ],
  });

  const initialState = EditorState.create({ doc, plugins });
  assert.equal(plugins[0].getState(initialState).find().length, 0);

  const loaded = await ensureLanguageLoaded("rust");
  assert.equal(loaded, true);
  assert.equal(lazyLowlight.registered("rust"), true);
  assert.equal(lazyLowlight.registered("rs"), true);

  const tr = initialState.tr
    .setNodeMarkup(0, undefined, { ...initialState.doc.nodeAt(0).attrs })
    .setMeta("addToHistory", false)
    .setMeta("lowlightRefresh", true);
  assert.equal(tr.docChanged, true);
  const refreshedState = initialState.apply(tr);
  assert.ok(plugins[0].getState(refreshedState).find().length > 0);

  const upperResult = lazyLowlight.highlight("Rust", "fn main() {}");
  assert.ok(upperResult.children.length > 0);
});

test("scoped select-all selects only active document content and preserves inputs and editors", async () => {
  const { readFileSync } = await import("node:fs");
  const { performScopedSelectAll, resolveSelectAllTarget } = await import("../src/lib/selectAll.ts");

  assert.equal(shortcutAction({ key: "a", metaKey: true }, { editable: false }), "select-all");
  assert.equal(shortcutAction({ key: "a", metaKey: true }, { editable: true }), undefined);

  const selectedNodes = [];
  const fakeSel = {
    removeAllRanges() {
      selectedNodes.length = 0;
    },
    addRange(r) {
      selectedNodes.push(r.node);
    },
  };
  const makeDoc = ({ activeElement = null, panel = null, modal = null } = {}) => ({
    activeElement,
    getSelection: () => fakeSel,
    createRange: () => ({
      node: null,
      selectNodeContents(node) {
        this.node = node;
      },
    }),
    execCommand: () => false,
    querySelector(sel) {
      if (sel.includes("modal-overlay")) return modal;
      if (sel.includes("tab-panel.is-active")) return panel;
      return null;
    },
  });

  // 1. Input / textarea calls .select() directly (e.g. JSON Raw mode, search bar).
  let inputSelected = false;
  const fakeTextarea = { tagName: "TEXTAREA", select() { inputSelected = true; } };
  const rInput = performScopedSelectAll(makeDoc({ activeElement: fakeTextarea }));
  assert.equal(rInput.scope, "input");
  assert.equal(inputSelected, true);

  // 2. ContentEditable root (e.g. Tiptap/ProseMirror) selects only that root.
  const editableRoot = { isContentEditable: true, getAttribute: () => "true", parentElement: null, parentNode: null };
  const editableChild = { isContentEditable: true, getAttribute: () => null, parentElement: editableRoot, parentNode: editableRoot };
  const rEdit = performScopedSelectAll(makeDoc({ activeElement: editableChild }));
  assert.equal(rEdit.scope, "contenteditable");
  assert.equal(selectedNodes[0], editableRoot);

  // 3. CSV tabular panel selects .tabular-body, excluding filter bar, header chrome, and RightInspector.
  const tabularBody = { name: "tabular-body" };
  const csvPanel = { querySelector: (sel) => (sel === ".tabular-body" ? tabularBody : null) };
  assert.equal(resolveSelectAllTarget(makeDoc({ panel: csvPanel })), tabularBody);
  const rCsv = performScopedSelectAll(makeDoc({ panel: csvPanel }));
  assert.equal(rCsv.scope, "document");
  assert.equal(selectedNodes[0], tabularBody);

  // 4. JSON Tree panel selects .json-tree, excluding .json-toolbar and .json-message.
  const jsonTree = { name: "json-tree" };
  const jsonPanel = { querySelector: (sel) => (sel === ".json-tree" ? jsonTree : null) };
  assert.equal(resolveSelectAllTarget(makeDoc({ panel: jsonPanel })), jsonTree);

  // 5. Open modal blocks background document selection, while closed mounted backdrops do not.
  const rModal = performScopedSelectAll(makeDoc({ panel: csvPanel, modal: { name: "modal" } }));
  assert.equal(rModal.scope, "none");

  const makeSelectorDoc = ({ panel = null, openModalSelectors = [] } = {}) => ({
    activeElement: null,
    getSelection: () => fakeSel,
    createRange: () => ({
      node: null,
      selectNodeContents(node) {
        this.node = node;
      },
    }),
    execCommand: () => false,
    querySelector(sel) {
      if (sel.includes("tab-panel.is-active")) return panel;
      const parts = sel.split(",").map((s) => s.trim());
      for (const part of parts) {
        if (openModalSelectors.includes(part)) return { selector: part };
      }
      return null;
    },
  });

  // Closed CommandPalette/ExportModal/GlobalSearchModal remain mounted with .palette-backdrop
  // (without .is-open) and must NOT block Cmd+A / Edit > Select All.
  for (const closedSel of [".palette-backdrop", ".global-search-backdrop"]) {
    const rClosed = performScopedSelectAll(
      makeSelectorDoc({ panel: csvPanel, openModalSelectors: [closedSel] })
    );
    assert.equal(
      rClosed.scope,
      "document",
      `closed ${closedSel} must not block scoped select-all`
    );
    assert.equal(selectedNodes[0], tabularBody);
  }
  for (const openSel of [
    ".modal-backdrop",
    ".palette-backdrop.is-open",
    ".global-search-backdrop.is-open",
    "dialog[open]",
  ]) {
    const rOpen = performScopedSelectAll(
      makeSelectorDoc({ panel: csvPanel, openModalSelectors: [openSel] })
    );
    assert.equal(rOpen.scope, "none", `open ${openSel} must block background select-all`);
  }

  // 5b. Real rendered class names resolve correctly (not legacy .prose/.prose-sheet).
  const { DOC_SELECT_ROOT_SELECTORS } = await import("../src/lib/selectAll.ts");
  assert.ok(
    !DOC_SELECT_ROOT_SELECTORS.includes(".prose-sheet") &&
      !DOC_SELECT_ROOT_SELECTORS.includes(".prose"),
    "DOC_SELECT_ROOT_SELECTORS should use actual rendered class names instead of .prose/.prose-sheet"
  );
  const actualClassTargets = [
    ".doc-prose.markdown-prose",
    ".doc-prose.docx-page",
    ".ProseMirror",
    ".tabular-body",
    ".json-tree",
    ".pdf-text-layer",
    ".pdf-canvas-wrap",
    ".pptx-canvas",
    ".zip-table",
  ];
  for (const cls of actualClassTargets) {
    const node = { name: cls };
    const panel = { querySelector: (sel) => (sel === cls ? node : null) };
    assert.equal(
      resolveSelectAllTarget(makeSelectorDoc({ panel })),
      node,
      `expected ${cls} to resolve as select-all target`
    );
  }

  // PDF wrapper drills down to .pdf-text-layer so page indicator badges and overlays are excluded.
  const pdfTextLayerNode = { name: "pdf-text-layer" };
  const pdfCanvasWrapNode = {
    name: "pdf-canvas-wrap",
    className: "pdf-canvas-wrap",
    querySelector: (sel) => (sel === ".pdf-text-layer" ? pdfTextLayerNode : null),
  };
  const pdfWrapPanel = {
    querySelector: (sel) => (sel === "[data-doc-select-root='true']" ? pdfCanvasWrapNode : null),
  };
  assert.equal(resolveSelectAllTarget(makeSelectorDoc({ panel: pdfWrapPanel })), pdfTextLayerNode);

  // Focusing JSON tree root during Cmd+A works immediately even when activeElement is a row button or body.
  let treeFocusedWith = null;
  const focusableJsonTree = {
    name: "json-tree",
    focus(opts) {
      treeFocusedWith = opts;
    },
  };
  const rowButton = { tagName: "BUTTON", isContentEditable: false };
  const jsonFocusPanel = {
    querySelector: (sel) => (sel === ".json-tree" ? focusableJsonTree : null),
  };
  const rJson = performScopedSelectAll(
    makeDoc({ activeElement: rowButton, panel: jsonFocusPanel })
  );
  assert.equal(rJson.scope, "document");
  assert.equal(selectedNodes[0], focusableJsonTree);
  assert.deepEqual(treeFocusedWith, { preventScroll: true });

  // Unfocused raw JSON textarea resolved via [data-doc-select-root='true'] calls .select().
  let rawSelected = false;
  const rawTextarea = {
    tagName: "TEXTAREA",
    type: "textarea",
    select() {
      rawSelected = true;
    },
  };
  const jsonRawPanel = {
    querySelector: (sel) => (sel === "[data-doc-select-root='true']" ? rawTextarea : null),
  };
  const rRaw = performScopedSelectAll(makeSelectorDoc({ panel: jsonRawPanel }));
  assert.equal(rRaw.scope, "input");
  assert.equal(rawSelected, true);

  // Verify actual viewer source files apply data-doc-select-root="true" to their content roots.
  const richHtmlSrc = readFileSync(new URL("../src/viewers/RichHtmlViewer.tsx", import.meta.url), "utf8");
  assert.match(richHtmlSrc, /className="doc-prose docx-page"\s+data-doc-select-root="true"/);
  assert.match(richHtmlSrc, /className="doc-prose markdown-prose"\s+data-doc-select-root="true"/);
  const tiptapSrc = readFileSync(new URL("../src/viewers/TiptapEditor.tsx", import.meta.url), "utf8");
  assert.match(tiptapSrc, /"data-doc-select-root":\s*"true"/);
  const jsonViewerSrc = readFileSync(new URL("../src/viewers/JsonViewer.tsx", import.meta.url), "utf8");
  assert.match(jsonViewerSrc, /className="json-raw"\s+data-doc-select-root="true"/);
  assert.match(jsonViewerSrc, /performScopedSelectAll\(document\)/);
  assert.match(jsonViewerSrc, /fullText=\{raw\}/);
  const jsonTreeSrc = readFileSync(new URL("../src/components/JsonTree.tsx", import.meta.url), "utf8");
  assert.match(jsonTreeSrc, /className="json-tree"\s+data-doc-select-root="true"/);
  assert.match(jsonTreeSrc, /viewport\.current\?\.focus\(\{\s*preventScroll:\s*true\s*\}\)/);
  assert.match(jsonTreeSrc, /className="json-type"\s+data-select-exclude="true"/);
  assert.match(jsonTreeSrc, /className="json-count"\s+data-select-exclude="true"/);
  assert.match(jsonTreeSrc, /className="json-row-actions"\s+data-select-exclude="true"/);
  const tabularSrc = readFileSync(new URL("../src/viewers/TabularViewer.tsx", import.meta.url), "utf8");
  assert.match(tabularSrc, /className="tabular-body"\s+data-doc-select-root="true"/);
  assert.match(tabularSrc, /!scrollRef\.current\?\.contains\(e\.target\)/);
  const pdfSrc = readFileSync(new URL("../src/viewers/PdfViewer.tsx", import.meta.url), "utf8");
  assert.match(pdfSrc, /className="pdf-text-layer"\s+data-doc-select-root="true"/);
  assert.match(pdfSrc, /className="pdf-status"\s+data-select-exclude="true"/);
  assert.match(pdfSrc, /className="pdf-thumb-label"\s+data-select-exclude="true"/);
  assert.match(pdfSrc, /className="pdf-page-pin-cluster"\s+data-select-exclude="true"/);
  assert.match(pdfSrc, /className="pdf-freetext-chip"\s+data-select-exclude="true"/);
  const pptxSrc = readFileSync(new URL("../src/viewers/PptxViewer.tsx", import.meta.url), "utf8");
  assert.match(pptxSrc, /className="pptx-canvas"\s+data-doc-select-root="true"/);
  const zipSrc = readFileSync(new URL("../src/viewers/ZipViewer.tsx", import.meta.url), "utf8");
  assert.match(zipSrc, /className="zip-table"\s+data-doc-select-root="true"/);
  const xlsxSrc = readFileSync(new URL("../src/viewers/OfficeKitXlsxViewer.tsx", import.meta.url), "utf8");
  assert.match(xlsxSrc, /copyTextToClipboard/);
  assert.match(xlsxSrc, /controller\.getClipboardData\(\)/);

  // 6. Native macOS menu routes Edit > Select All through folio-select-all instead of AppKit DOM-wide select_all().
  const libRs = readFileSync(new URL("../src-tauri/src/lib.rs", import.meta.url), "utf8");
  assert.ok(!libRs.includes(".select_all()"), "native menu should not call unfiltered select_all()");
  assert.ok(libRs.includes('action("select-all", "Select All", "Cmd+A")'), "native menu should route Select All to Folio");

  // 7. RightInspector root and PDF page-indicator chrome are non-selectable while content stays selectable.
  const appCss = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
  assert.match(appCss, /\.right-inspector,[\s\S]*?user-select:\s*none/);
  assert.match(appCss, /\.pdf-status,[\s\S]*?user-select:\s*none/);
  assert.match(appCss, /\.pdf-thumb-label,[\s\S]*?user-select:\s*none/);
  assert.match(appCss, /\.pdf-canvas-wrap,[\s\S]*?user-select:\s*none/);
  assert.match(appCss, /\.doc-stats-item,[\s\S]*?user-select:\s*none/);
  assert.match(appCss, /\[data-select-exclude="true"\]\s*\{[\s\S]*?user-select:\s*none/);
  assert.match(appCss, /\.right-inspector :is\(input, textarea, \[contenteditable="true"\], \.chat-thread\)\s*\{[\s\S]*?user-select:\s*text/);
});

test("icons use lucide-react with zero inline UI SVGs, zero emoji/glyph icons, and v0.3.3 manifests", async () => {
  const { readdirSync, readFileSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const {
    computePreviewScale,
    pointerDeltaToLogicalWidth,
    resolveTargetWidth,
    toggleResponsiveOrientation,
  } = await import("../src/lib/responsivePreview.ts");

  const iconsSrc = readFileSync(new URL("../src/components/Icons.tsx", import.meta.url), "utf8");
  assert.ok(iconsSrc.includes('from "lucide-react/icons/'), "Icons.tsx must use per-icon lucide-react imports");
  assert.ok(!iconsSrc.includes('from "lucide-react"'), "Icons.tsx must not import from the lucide-react barrel");
  assert.ok(!iconsSrc.includes("<svg"), "Icons.tsx must not contain hand-coded <svg> elements");
  assert.ok(iconsSrc.includes("ICON_SIZE = 16"), "Icons.tsx must define 16px UI icons");
  assert.ok(iconsSrc.includes("ICON_STROKE_WIDTH = 1.5"), "Icons.tsx must use stroke width 1.5");
  assert.ok(iconsSrc.includes("absoluteStrokeWidth: true"), "Icons.tsx must enable absoluteStrokeWidth");
  assert.ok(iconsSrc.includes("TOOLBAR_ICON_SIZE = 18"), "Icons.tsx must define 18px toolbar icons");
  assert.ok(iconsSrc.includes("normalizeIconSize"), "Icons.tsx must enforce 16/18px sizes centrally");

  const walk = (dir) => {
    const out = [];
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) out.push(...walk(full));
      else if (/\.(ts|tsx|css|html)$/.test(entry)) out.push(full);
    }
    return out;
  };

  const srcRoot = new URL("../src", import.meta.url).pathname;
  const emojiRx = /[\u{1F000}-\u{1FAFF}\u2600-\u27BF\u2300-\u23FF\u2B00-\u2BFF]/u;
  const uiGlyphRx = /[\u2190-\u2190\u2192-\u2192\u21E7\u2318\u2325\u2303\u23CE\u232B\u25B2\u25BC\u25C0\u25B6\u25B8\u25BE\u22EE\u22EF\u2713\u2714\u2715\u2716]/u;
  const badIconSizeRx = /<[A-Za-z0-9_]+Icon\b[^>]*\bsize=\{(?!16\}|18\}|TOOLBAR_ICON_SIZE\}|ICON_SIZE\}|size\})/;

  for (const file of walk(srcRoot)) {
    const content = readFileSync(file, "utf8");
    assert.ok(!emojiRx.test(content), `Unexpected emoji/pictograph in ${file}`);
    assert.ok(!uiGlyphRx.test(content), `Unexpected UI glyph in ${file}`);
    assert.ok(!content.includes("\u2014"), `Unexpected em dash in ${file}`);
    if (/\.(ts|tsx)$/.test(file) && !file.endsWith("/src/components/Icons.tsx")) {
      assert.ok(!badIconSizeRx.test(content), `Unexpected non-16/18 icon size in ${file}`);
    }
    // Only PdfViewer annotation overlay canvas may contain an inline <svg>.
    if (content.includes("<svg")) {
      assert.ok(file.endsWith("/src/viewers/PdfViewer.tsx"), `Unexpected inline <svg> in ${file}`);
    }
  }

  // Version consistency at 0.3.3.
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const tauriConf = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"));
  assert.equal(pkg.version, "0.3.3");
  assert.equal(tauriConf.version, "0.3.3");

  // Responsive preview helpers and shortcuts.
  assert.equal(shortcutAction({ key: "1", metaKey: true, altKey: true }), "preview-fit");
  assert.equal(shortcutAction({ key: "2", metaKey: true, altKey: true }), "preview-desktop");
  assert.equal(shortcutAction({ key: "3", metaKey: true, altKey: true }), "preview-tablet");
  assert.equal(shortcutAction({ key: "4", metaKey: true, altKey: true }), "preview-phone");
  assert.equal(shortcutAction({ key: "5", metaKey: true, altKey: true }), "preview-custom");
  assert.equal(shortcutAction({ key: "r", metaKey: true, altKey: true }), "preview-rotate");
  assert.equal(resolveTargetWidth({ preset: "desktop", orientation: "portrait", customWidth: 960 }), 1280);
  assert.equal(resolveTargetWidth({ preset: "tablet", orientation: "portrait", customWidth: 960 }), 820);
  assert.equal(resolveTargetWidth({ preset: "tablet", orientation: "landscape", customWidth: 960 }), 1180);
  assert.equal(resolveTargetWidth({ preset: "phone", orientation: "portrait", customWidth: 960 }), 390);
  assert.equal(resolveTargetWidth(toggleResponsiveOrientation({ preset: "phone", orientation: "portrait", customWidth: 960 })), 844);
  assert.ok(computePreviewScale(1280, 680) < 1);
  assert.equal(pointerDeltaToLogicalWidth(800, 50, 1, "right"), 900);

  const {
    RESPONSIVE_PRESETS,
    computeScaledFrameHeight,
    stepPreviewWidth,
  } = await import("../src/lib/responsivePreview.ts");
  assert.deepEqual(
    RESPONSIVE_PRESETS.map((p) => p.label),
    ["Fit", "Desktop", "Tablet", "Phone", "Custom"]
  );
  assert.equal(computeScaledFrameHeight(500, 0.5), 1000);
  assert.equal(computeScaledFrameHeight(500, 1), 500);
  assert.equal(stepPreviewWidth(800, 16), 816);
  assert.equal(stepPreviewWidth(280, -32), 280);
  assert.equal(stepPreviewWidth(1920, 64), 1920);

  // ResponsivePreviewShell preserves mounted viewers across Fit <-> device and exposes keyboard resize handles.
  const rpMenuSrc = readFileSync(new URL("../src/components/ResponsivePreviewMenu.tsx", import.meta.url), "utf8");
  assert.ok(rpMenuSrc.includes("ResponsivePreviewShell"));
  assert.ok(rpMenuSrc.includes("tabIndex={0}"));
  assert.ok(rpMenuSrc.includes("aria-valuenow={targetWidth}"));
  assert.ok(rpMenuSrc.includes('import("./ResponsivePreviewFrame")'));
  const rpFrameSrc = readFileSync(new URL("../src/components/ResponsivePreviewFrame.tsx", import.meta.url), "utf8");
  assert.ok(rpFrameSrc.includes("ArrowLeft") && rpFrameSrc.includes("ArrowRight"));
  assert.ok(rpFrameSrc.includes("Home") && rpFrameSrc.includes("End"));
  assert.ok(!rpFrameSrc.includes("export function ResponsivePreviewControl"));
  const appSrc = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.ok(appSrc.includes("<ResponsivePreviewShell"));
  assert.ok(!appSrc.includes('if (tabResp.preset === "fit") return viewerNode;'));
});
