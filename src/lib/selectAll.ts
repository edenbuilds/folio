export const DOC_SELECT_ROOT_SELECTORS = [
  "[data-doc-select-root='true']",
  ".tabular-body",
  ".json-tree",
  ".doc-prose.docx-page",
  ".doc-prose.markdown-prose",
  ".ProseMirror",
  ".pdf-text-layer",
  ".pdf-canvas-wrap",
  ".pptx-canvas",
  ".zip-table",
  ".doc-prose",
] as const;

export const SELECT_EXCLUDE_SELECTOR = [
  "[data-select-exclude='true']",
  ".pdf-status",
  ".pdf-thumbs-sidebar",
  ".pdf-thumb-label",
  ".pdf-page-pin-cluster",
  ".pdf-freetext-chip",
  ".pdf-forms-sidebar",
  ".inline-pdf-loading",
  ".review-citation",
  ".doc-stats-bar",
  ".doc-header-meta-bar",
  ".json-row-actions",
  ".json-type",
  ".json-count",
].join(", ");

export const OPEN_MODAL_SELECTOR =
  ".modal-overlay, .modal-backdrop, .palette-backdrop.is-open, .global-search-backdrop.is-open, dialog[open]";

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

export function isTextEditableControl(el: unknown): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el || typeof el !== "object") return false;
  const tag = (el as { tagName?: string }).tagName?.toUpperCase();
  if (tag === "TEXTAREA") return true;
  if (tag === "INPUT") {
    const type = ((el as { type?: string }).type ?? "text").toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

export function findContentEditableRoot(node: unknown): HTMLElement | null {
  if (!node || typeof node !== "object") return null;
  let cur: Node | null = node as Node;
  while (cur) {
    if (
      typeof (cur as HTMLElement).getAttribute === "function" &&
      (cur as HTMLElement).isContentEditable
    ) {
      let root = cur as HTMLElement;
      while (
        root.parentElement &&
        root.parentElement.isContentEditable
      ) {
        root = root.parentElement;
      }
      return root;
    }
    cur = (cur as { parentNode?: Node | null }).parentNode ?? null;
  }
  return null;
}

function refineSelectAllTarget(el: Element): Element {
  const isPdfWrap =
    (typeof (el as { classList?: { contains?: (c: string) => boolean } }).classList?.contains ===
      "function" &&
      (el as { classList: { contains: (c: string) => boolean } }).classList.contains(
        "pdf-canvas-wrap"
      )) ||
    (typeof (el as { className?: unknown }).className === "string" &&
      (el as { className: string }).className.split(/\s+/).includes("pdf-canvas-wrap"));
  if (isPdfWrap && typeof (el as { querySelector?: (sel: string) => Element | null }).querySelector === "function") {
    const textLayer = el.querySelector(".pdf-text-layer");
    if (textLayer) return textLayer;
  }
  return el;
}

export function resolveSelectAllTarget(doc: {
  querySelector: (selector: string) => Element | null;
}): Element | null {
  const activePanel =
    doc.querySelector(".content-scroll.tab-panel.is-active.is-pane-focused") ??
    doc.querySelector(".content-scroll.tab-panel.is-active");
  if (!activePanel) return null;
  for (const selector of DOC_SELECT_ROOT_SELECTORS) {
    const match = activePanel.querySelector(selector);
    if (match) return refineSelectAllTarget(match);
  }
  return activePanel;
}

export interface SelectAllResult {
  scope: "input" | "contenteditable" | "document" | "none";
  target?: unknown;
}

export function performScopedSelectAll(doc: Document = document): SelectAllResult {
  const active = doc.activeElement;
  if (isTextEditableControl(active)) {
    active.select();
    return { scope: "input", target: active };
  }

  const editableRoot = findContentEditableRoot(active);
  if (editableRoot) {
    try {
      if (typeof doc.execCommand === "function" && doc.execCommand("selectAll")) {
        return { scope: "contenteditable", target: editableRoot };
      }
    } catch {
      // Fall through to DOM Range selection.
    }
    const sel = doc.getSelection?.() ?? null;
    if (sel && typeof doc.createRange === "function") {
      const range = doc.createRange();
      range.selectNodeContents(editableRoot);
      sel.removeAllRanges();
      sel.addRange(range);
      return { scope: "contenteditable", target: editableRoot };
    }
    return { scope: "contenteditable", target: editableRoot };
  }

  // If a modal dialog is open, do not select document text behind it.
  // Closed CommandPalette, ExportModal, and GlobalSearchModal remain mounted
  // without .is-open, so match only open backdrops and mounted modal-backdrop dialogs.
  if (doc.querySelector(OPEN_MODAL_SELECTOR)) {
    return { scope: "none" };
  }

  const target = resolveSelectAllTarget(doc);
  if (!target) return { scope: "none" };

  if (isTextEditableControl(target)) {
    target.select();
    return { scope: "input", target };
  }

  const sel = doc.getSelection?.() ?? null;
  if (!sel || typeof doc.createRange !== "function") {
    return { scope: "none" };
  }

  // Move focus to the focusable document root (e.g. .json-tree with tabIndex={0})
  // so WKWebView applies and copies the Range even when focus was on a tree row button
  // or outside the viewer immediately after opening the file.
  const focusFn = (target as { focus?: (opts?: { preventScroll?: boolean }) => void }).focus;
  if (typeof focusFn === "function" && active !== target) {
    try {
      focusFn.call(target, { preventScroll: true });
    } catch {
      // Ignore focus errors in non-interactive containers.
    }
  }

  const range = doc.createRange();
  range.selectNodeContents(target);
  sel.removeAllRanges();
  sel.addRange(range);
  return { scope: "document", target };
}
