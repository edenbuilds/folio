import DOMPurify from "dompurify";

const ALLOWED_TAGS = [
  "h1", "h2", "h3", "h4", "h5", "h6",
  "p", "br", "hr", "blockquote", "pre", "code",
  "ul", "ol", "li", "dl", "dt", "dd",
  "strong", "em", "u", "ins", "del", "s", "sub", "sup", "mark",
  "table", "thead", "tbody", "tfoot", "tr", "th", "td",
  "a", "img", "div", "span", "input",
];

const ALLOWED_ATTR = [
  "id", "class", "href", "title", "alt", "src", "loading",
  "colspan", "rowspan", "type", "checked", "disabled",
];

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
      /^data:image\/(png|jpeg|gif|webp);base64,/i.test(src) ||
      src.startsWith("docstream://");
    if (!safeImg) {
      node.removeAttribute("src");
    }
  }
});

export function sanitizeHtml(dirty: string): string {
  return DOMPurify.sanitize(dirty, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    FORBID_TAGS: ["script", "style", "iframe", "object", "embed", "svg", "math"],
    FORBID_ATTR: ["onerror", "onload", "onclick", "style"],
  });
}
