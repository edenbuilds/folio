import assert from "node:assert/strict";
import test from "node:test";
import { describeOpenError } from "../src/lib/format.ts";
import { reorderTabs, shortcutAction } from "../src/lib/navigation.ts";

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
