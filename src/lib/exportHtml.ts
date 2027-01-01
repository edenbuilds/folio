import { copyTextToClipboard } from "./clipboard";

const INLINE_PROPS = [
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "color",
  "background-color",
  "margin-top",
  "margin-bottom",
  "padding",
  "border",
  "border-left",
  "border-collapse",
  "border-radius",
  "text-align",
  "overflow-x",
];

/**
 * Produces inline-styled HTML (doocs/md publishing pattern) so pasting into
 * Apple Mail, Notion, Substack, or WeChat keeps crisp typography and tables.
 */
export function buildInlineStyledHtml(source: HTMLElement): string {
  const clone = source.cloneNode(true) as HTMLElement;
  const origNodes = [source, ...Array.from(source.querySelectorAll<HTMLElement>("*"))];
  const cloneNodes = [clone, ...Array.from(clone.querySelectorAll<HTMLElement>("*"))];

  for (let i = 0; i < origNodes.length && i < cloneNodes.length; i++) {
    const computed = window.getComputedStyle(origNodes[i]);
    const rules: string[] = [];
    for (const prop of INLINE_PROPS) {
      const val = computed.getPropertyValue(prop);
      if (val && val !== "none" && val !== "0px" && val !== "rgba(0, 0, 0, 0)") {
        rules.push(`${prop}:${val}`);
      }
    }
    if (rules.length > 0) {
      cloneNodes[i].setAttribute("style", rules.join(";"));
    }
    cloneNodes[i].removeAttribute("class");
    cloneNodes[i].removeAttribute("id");
  }

  return clone.outerHTML;
}

import type { PptxSlide } from "../types/document";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Generates clean standalone HTML for a PowerPoint deck so PPTX exports
 * support the Standalone Styled HTML option without requiring a prose DOM node.
 */
export function buildPptxStandaloneHtml(title: string, slides: PptxSlide[]): string {
  const sections = slides
    .map((slide, idx) => {
      const heading = escapeHtml(slide.title || `Slide ${idx + 1}`);
      const bodyBlocks = slide.textBoxes
        .filter((tb) => !tb.isTitle)
        .flatMap((tb) => tb.paragraphs)
        .map((p) => {
          const text = p.runs.map((r) => r.text).join("").trim();
          if (!text) return "";
          const escaped = escapeHtml(text);
          return p.bulletLevel !== null ? `<li>${escaped}</li>` : `<p>${escaped}</p>`;
        })
        .filter(Boolean)
        .join("\n");
      const tables = slide.tables
        .map((tbl) => {
          const rows = tbl.rows
            .map((row, rIdx) => {
              const tag = rIdx === 0 ? "th" : "td";
              return `<tr>${row.map((cell) => `<${tag}>${escapeHtml(cell)}</${tag}>`).join("")}</tr>`;
            })
            .join("");
          return `<table>${rows}</table>`;
        })
        .join("\n");
      const notes = slide.notes.trim()
        ? `<aside class="notes"><strong>Notes:</strong> ${escapeHtml(slide.notes.trim())}</aside>`
        : "";
      const bg = slide.backgroundColor ? ` style="background:${escapeHtml(slide.backgroundColor)}"` : "";
      return `<section class="slide"${bg}><div class="slide-num">Slide ${idx + 1}</div><h2>${heading}</h2>${bodyBlocks}${tables}${notes}</section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  body { margin: 0; padding: 32px 24px; background: #f1f2f6; color: #17161b; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif; line-height: 1.5; }
  .deck { max-width: 860px; margin: 0 auto; display: flex; flex-direction: column; gap: 20px; }
  .slide { background: #ffffff; border: 1px solid #e4e6ee; border-radius: 12px; padding: 28px 32px; overflow-wrap: anywhere; }
  .slide-num { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; color: #686776; margin-bottom: 6px; }
  h2 { margin: 0 0 12px; font-size: 22px; letter-spacing: -0.02em; }
  p, li { margin: 0 0 8px; font-size: 14px; }
  table { display: block; overflow-x: auto; -webkit-overflow-scrolling: touch; border-collapse: collapse; width: 100%; max-width: 100%; margin: 12px 0; font-size: 13px; }
  th, td { border: 1px solid #e4e6ee; padding: 6px 10px; text-align: left; }
  th { background: #f1f2f6; font-weight: 600; }
  .notes { margin-top: 16px; padding-top: 12px; border-top: 1px solid #e4e6ee; font-size: 12.5px; color: #52515e; }
  @media (max-width: 600px) {
    body { padding: 16px 12px; }
    .slide { padding: 18px 16px; }
    h2 { font-size: 18px; }
  }
</style>
</head>
<body><main class="deck">${sections}</main></body>
</html>`;
}

export async function copyStyledHtml(source: HTMLElement): Promise<void> {
  const styled = buildInlineStyledHtml(source);
  const plain = source.innerText;

  if (navigator.clipboard && typeof ClipboardItem !== "undefined") {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([styled], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" }),
        }),
      ]);
      return;
    } catch {
      // Fall through to plain text fallback when ClipboardItem write is rejected.
    }
  }

  await copyTextToClipboard(plain);
}
