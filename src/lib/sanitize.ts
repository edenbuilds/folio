import DOMPurify from "dompurify";

const ALLOWED_TAGS = [
  "h1", "h2", "h3", "h4", "h5", "h6",
  "p", "br", "hr", "blockquote", "pre", "code",
  "header", "footer", "section", "article", "figure", "figcaption",
  "ul", "ol", "li", "dl", "dt", "dd",
  "strong", "b", "em", "i", "u", "ins", "del", "s", "sub", "sup", "mark",
  "table", "thead", "tbody", "tfoot", "tr", "th", "td", "colgroup", "col",
  "a", "img", "div", "span", "input",
];

const ALLOWED_ATTR = [
  "id", "class", "href", "title", "alt", "src", "loading", "width", "height",
  "colspan", "rowspan", "type", "checked", "disabled", "align", "style",
  "data-math-style",
];

const SAFE_STYLE_PROPS = new Set([
  "text-align",
  "font-weight",
  "font-style",
  "text-decoration",
  "color",
  "background-color",
  "width",
  "min-width",
  "max-width",
  "vertical-align",
  "padding",
  "padding-left",
  "padding-right",
  "padding-top",
  "padding-bottom",
  "margin-left",
  "margin-top",
  "margin-bottom",
  "border",
  "border-top",
  "border-bottom",
  "border-left",
  "border-right",
  "border-collapse",
  "font-size",
  "list-style-type",
  "page-break-before",
  "break-before",
]);

function filterInlineStyle(raw: string): string {
  const safeDecls: string[] = [];
  for (const part of raw.split(";")) {
    const idx = part.indexOf(":");
    if (idx <= 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (!SAFE_STYLE_PROPS.has(prop)) continue;
    if (!val || /url\s*\(|expression\s*\(|javascript:|@import|behavior\s*:/i.test(val)) {
      continue;
    }
    safeDecls.push(`${prop}: ${val}`);
  }
  return safeDecls.join("; ");
}

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A") {
    const href = node.getAttribute("href") ?? "";
    const safe =
      href.startsWith("#") ||
      href.startsWith("https://") ||
      href.startsWith("http://") ||
      href.startsWith("mailto:");
    if (!safe) {
      node.removeAttribute("href");
    }
    node.setAttribute("rel", "noopener noreferrer");
    node.setAttribute("target", "_blank");
  }
  if (node.tagName === "IMG") {
    const src = node.getAttribute("src") ?? "";
    const safeImg =
      /^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml|bmp|avif);base64,/i.test(src) ||
      src.startsWith("docstream://") ||
      src.startsWith("blob:") ||
      src.startsWith("https://") ||
      src.startsWith("http://");
    if (!safeImg) {
      node.removeAttribute("src");
    }
  }
  if (node.hasAttribute("style")) {
    const filtered = filterInlineStyle(node.getAttribute("style") ?? "");
    if (filtered) {
      node.setAttribute("style", filtered);
    } else {
      node.removeAttribute("style");
    }
  }
});

export function sanitizeHtml(dirty: string): string {
  return DOMPurify.sanitize(dirty, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|docstream|blob|data):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "svg", "math"],
    FORBID_ATTR: ["onerror", "onload", "onclick", "onmouseover", "onfocus"],
  });
}
