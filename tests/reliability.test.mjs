import assert from "node:assert/strict";
import test from "node:test";
import { describeOpenError } from "../src/lib/format.ts";
import { renderMarkdownPreviewHtml } from "../src/lib/markdownLite.ts";
import { fuzzyScore, reorderTabs, shortcutAction } from "../src/lib/navigation.ts";
import { compareCellValues, cycleMultiSort } from "../src/lib/sortFilter.ts";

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
