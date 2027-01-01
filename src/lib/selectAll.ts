export const DOC_SELECT_ROOT_SELECTORS = [
  "[data-doc-select-root='true']",
  ".tabular-body",
  ".json-tree",
  ".doc-prose.docx-page",
  ".doc-prose.markdown-prose",
  ".ProseMirror",
  ".pdf-canvas-wrap",
  ".pptx-canvas",
  ".zip-table",
  ".doc-prose",
] as const;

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

export function resolveSelectAllTarget(doc: {
  querySelector: (selector: string) => Element | null;
}): Element | null {
  const activePanel =
    doc.querySelector(".content-scroll.tab-panel.is-active.is-pane-focused") ??
    doc.querySelector(".content-scroll.tab-panel.is-active");
  if (!activePanel) return null;
  for (const selector of DOC_SELECT_ROOT_SELECTORS) {
    const match = activePanel.querySelector(selector);
    if (match) return match;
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
  const range = doc.createRange();
  range.selectNodeContents(target);
  sel.removeAllRanges();
  sel.addRange(range);
  return { scope: "document", target };
}
