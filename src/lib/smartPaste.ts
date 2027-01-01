/**
 * Cleans pasted HTML from Microsoft Word, Google Docs, and web pages.
 * Strips mso-* inline styles, <o:p>, XML/HTML comments, Office metadata tags,
 * and empty/redundant wrapper spans or font tags while preserving rich structure.
 */

const STRIP_TAGS = new Set([
  "meta",
  "link",
  "style",
  "script",
  "title",
  "xml",
  "object",
  "embed",
  "noscript",
]);

const ALLOWED_STYLE_PROPS = new Set([
  "text-align",
  "color",
  "background-color",
  "font-weight",
  "font-style",
  "text-decoration",
  "width",
]);

function cleanStyleAttribute(rawStyle: string): string {
  const parts = rawStyle.split(";");
  const kept: string[] = [];

  for (const part of parts) {
    const idx = part.indexOf(":");
    if (idx <= 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (!prop || !val) continue;
    if (prop.startsWith("mso-") || prop.startsWith("-webkit-") || prop.startsWith("--")) {
      continue;
    }
    if (!ALLOWED_STYLE_PROPS.has(prop)) continue;
    if (prop === "background-color" && /^(transparent|inherit|initial|rgb\(255,\s*255,\s*255\)|#fff(?:fff)?)$/i.test(val)) {
      continue;
    }
    if (prop === "color" && /^(windowtext|inherit|initial|rgb\(0,\s*0,\s*0\)|#000(?:000)?)$/i.test(val)) {
      continue;
    }
    if (prop === "text-align" && val.toLowerCase() === "start") {
      continue;
    }
    kept.push(`${prop}: ${val}`);
  }

  return kept.join("; ");
}

function unwrapElement(el: Element): void {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) {
    parent.insertBefore(el.firstChild, el);
  }
  parent.removeChild(el);
}

function isGoogleDocsWrapperBold(el: HTMLElement): boolean {
  const fw = el.style.fontWeight;
  return fw === "bold" || Number(fw) >= 600;
}

function isGoogleDocsWrapperItalic(el: HTMLElement): boolean {
  return el.style.fontStyle === "italic";
}

function isGoogleDocsWrapperUnderline(el: HTMLElement): boolean {
  return el.style.textDecoration.includes("underline");
}

function isGoogleDocsWrapperStrike(el: HTMLElement): boolean {
  return el.style.textDecoration.includes("line-through");
}

export function cleanPastedHtml(html: string): string {
  if (!html || !html.trim()) return html;

  // Pre-strip Word conditional comments, XML declarations, and <o:p> tags before DOM parse.
  let pre = html
    .replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<\/?o:[^>]*>/gi, "")
    .replace(/<\/?w:[^>]*>/gi, "")
    .replace(/<\/?m:[^>]*>/gi, "")
    .replace(/<\/?v:[^>]*>/gi, "")
    .replace(/<\/?st1:[^>]*>/gi, "");

  if (typeof DOMParser === "undefined") {
    return pre.replace(/\sclass="Mso[^"]*"/gi, "");
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(pre, "text/html");
  const body = doc.body;

  // Remove non-content elements.
  for (const tag of Array.from(STRIP_TAGS)) {
    body.querySelectorAll(tag).forEach((el) => el.remove());
  }

  // Convert Word / Google Docs list-like paragraphs (<p class="MsoListParagraph">) if obvious.
  const allEls = Array.from(body.querySelectorAll("*")).reverse();
  for (const el of allEls) {
    if (!(el instanceof HTMLElement)) continue;
    const tag = el.tagName.toLowerCase();

    // Unwrap <font> tags cleanly, keeping meaningful color if present.
    if (tag === "font") {
      const color = el.getAttribute("color");
      if (color && !/^(#000|#000000|black|windowtext)$/i.test(color)) {
        const span = doc.createElement("span");
        span.style.color = color;
        while (el.firstChild) span.appendChild(el.firstChild);
        el.replaceWith(span);
      } else {
        unwrapElement(el);
      }
      continue;
    }

    // Remove Word/Docs proprietary attributes.
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (
        name === "class" ||
        name === "lang" ||
        name === "align" ||
        name === "valign" ||
        name === "bgcolor" ||
        name === "border" ||
        name === "cellpadding" ||
        name === "cellspacing" ||
        name === "dir" ||
        (name.startsWith("data-") &&
          name !== "data-type" &&
          name !== "data-checked" &&
          name !== "data-color")
      ) {
        if (name === "align" && (tag === "p" || /^h[1-6]$/.test(tag))) {
          el.style.textAlign = attr.value.toLowerCase();
        }
        el.removeAttribute(attr.name);
      }
    }

    // Preserve Google Docs styled-span semantic formatting before stripping style bloat.
    if (tag === "span") {
      const bold = isGoogleDocsWrapperBold(el);
      const italic = isGoogleDocsWrapperItalic(el);
      const underline = isGoogleDocsWrapperUnderline(el);
      const strike = isGoogleDocsWrapperStrike(el);
      const rawStyle = el.getAttribute("style") ?? "";
      const cleanedStyle = cleanStyleAttribute(rawStyle);
      const hasSemanticColor = /(?:^|;\s*)(?:color|background-color):/i.test(cleanedStyle);

      if (bold || italic || underline || strike) {
        let inner: Node = doc.createDocumentFragment();
        while (el.firstChild) inner.appendChild(el.firstChild);

        const wrap = (tagName: string, content: Node) => {
          const w = doc.createElement(tagName);
          w.appendChild(content);
          return w;
        };
        if (italic) inner = wrap("em", inner);
        if (bold) inner = wrap("strong", inner);
        if (underline) inner = wrap("u", inner);
        if (strike) inner = wrap("s", inner);

        if (hasSemanticColor) {
          const keptSpan = doc.createElement("span");
          const colorMatch = cleanedStyle.match(/color:\s*([^;]+)/i);
          const bgMatch = cleanedStyle.match(/background-color:\s*([^;]+)/i);
          if (bgMatch) {
            const mark = doc.createElement("mark");
            mark.setAttribute("data-color", bgMatch[1].trim());
            mark.style.backgroundColor = bgMatch[1].trim();
            mark.appendChild(inner);
            inner = mark;
          }
          if (colorMatch) {
            keptSpan.style.color = colorMatch[1].trim();
            keptSpan.appendChild(inner);
            el.replaceWith(keptSpan);
          } else {
            el.replaceWith(inner);
          }
        } else {
          el.replaceWith(inner);
        }
        continue;
      }

      if (hasSemanticColor) {
        const bgMatch = cleanedStyle.match(/background-color:\s*([^;]+)/i);
        const colorMatch = cleanedStyle.match(/color:\s*([^;]+)/i);
        if (bgMatch && !colorMatch) {
          const mark = doc.createElement("mark");
          mark.setAttribute("data-color", bgMatch[1].trim());
          mark.style.backgroundColor = bgMatch[1].trim();
          while (el.firstChild) mark.appendChild(el.firstChild);
          el.replaceWith(mark);
        } else {
          el.setAttribute("style", cleanedStyle);
        }
      } else {
        unwrapElement(el);
      }
      continue;
    }

    // Clean inline style attribute for all remaining elements.
    const rawStyle = el.getAttribute("style");
    if (rawStyle) {
      const cleaned = cleanStyleAttribute(rawStyle);
      if (cleaned) el.setAttribute("style", cleaned);
      else el.removeAttribute("style");
    }

    // Google Docs wraps entire pasted payload in <b id="docs-internal-guid-..."> with font-weight: normal.
    if (tag === "b" && el.id.startsWith("docs-internal-guid-")) {
      unwrapElement(el);
      continue;
    }

    if (el.id) {
      el.removeAttribute("id");
    }
  }

  return body.innerHTML.trim();
}
