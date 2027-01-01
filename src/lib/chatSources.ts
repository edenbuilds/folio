import type { OpenDocumentResponse, PdfViewerHandle, PptxViewerHandle } from "../types/document";
import type { IndexSource, ProseBlock } from "./docIndex";
import { readSheetPage } from "./ipc";

export const headingSelector = "h1,h2,h3,h4,h5,h6";

export function proseRoot(panel: HTMLElement | null) {
  return panel?.querySelector<HTMLElement>(".ProseMirror, .doc-prose");
}

// Use the rendered heading IDs, including duplicate titles and edited headings
// without IDs. Walking text nodes works in inactive (display: none) tabs too.
function proseBlocks(root: HTMLElement): ProseBlock[] {
  const blocks: ProseBlock[] = [];
  function visit(node: Node) {
    if (node instanceof HTMLElement && node.matches(headingSelector)) {
      blocks.push({ text: node.textContent?.trim() ?? "", headingId: node.id });
    } else if (node.nodeType === Node.TEXT_NODE) {
      if (node.textContent?.trim()) blocks.push({ text: node.textContent });
    } else if (!(node instanceof Element && node.matches("button,script,style,svg,[aria-hidden=true]"))) {
      node.childNodes.forEach(visit);
    }
  }
  visit(root);
  return blocks;
}

export async function readChatSource(
  doc: OpenDocumentResponse,
  panel: HTMLElement | null,
  pdf: PdfViewerHandle | null,
  deck: PptxViewerHandle | null,
  signal: AbortSignal
): Promise<IndexSource> {
  const { docId, fileName } = doc.metadata;
  const { initial } = doc;
  const { kind } = initial;
  switch (kind) {
    case "pdf":
      if (!pdf) throw new Error("PDF unavailable");
      return { docId, fileName, kind, pages: await pdf.readPageTexts(signal) };
    case "pptx":
      if (!deck) throw new Error("Presentation unavailable");
      return { docId, fileName, kind, slides: deck.readSlideTexts() };
    case "json":
      return { docId, fileName, kind, blocks: [{ text: initial.raw }] };
    case "markdown":
    case "docx": {
      const root = proseRoot(panel);
      if (!root && initial.html.trim()) throw new Error("Text unavailable");
      return { docId, fileName, kind, blocks: root ? proseBlocks(root) : [] };
    }
    case "tabular": {
      const sheets = [];
      for (const sheet of initial.sheets) {
        const lines: string[] = [];
        let offset = 0;
        while (true) {
          signal.throwIfAborted();
          const page = await readSheetPage({ docId, sheetIndex: sheet.index, offset, limit: 500 });
          if (!offset) lines.push(page.headers.join(" "));
          for (const row of page.rows) lines.push(row.join(" "));
          offset += page.rows.length;
          if (!page.rows.length || offset >= page.totalRows) break;
        }
        sheets.push({ name: sheet.name, text: lines.join("\n") });
      }
      return { docId, fileName, kind, sheets };
    }
    case "image":
      throw new Error("Images have no text layer");
    case "zip":
      return {
        docId,
        fileName,
        kind: "markdown",
        blocks: initial.archive.entries.map((entry) => ({
          text: `${entry.path} (${entry.isDir ? "folder" : `${entry.uncompressedSize} bytes`})`,
        })),
      };
  }
}
