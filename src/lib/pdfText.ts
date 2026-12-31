import type { TextContent } from "pdfjs-dist/types/src/display/api";

// PDF.js 5.7 uses for-await in getTextContent. WKWebView supports stream
// readers even when it does not expose ReadableStream[Symbol.asyncIterator].
export async function readPageText(stream: ReadableStream<TextContent>): Promise<string> {
  const reader = stream.getReader();
  const runs: string[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return runs.join(" ");
      for (const item of value.items) {
        if ("str" in item && item.str) runs.push(item.str);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
