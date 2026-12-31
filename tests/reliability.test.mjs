import assert from "node:assert/strict";
import test from "node:test";
import { describeOpenError } from "../src/lib/format.ts";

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
