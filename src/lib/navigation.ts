export const TAB_DRAG_MIME = "application/x-folio-tab";

export interface ShortcutEventLike {
  key: string;
  code?: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

export interface ShortcutOptions {
  editable?: boolean;
}

export function shortcutAction(
  e: ShortcutEventLike,
  opts?: ShortcutOptions
): string | undefined {
  const key = e.key.toLowerCase();
  if (e.metaKey && e.ctrlKey && !e.shiftKey && !e.altKey && key === "s") {
    return "toggle-sidebar";
  }
  if (e.altKey && !e.shiftKey && key === "f") {
    return "toggle-focus";
  }
  if (e.altKey && !e.shiftKey && (key === "0" || e.code === "Digit0")) {
    return "toggle-inspector";
  }
  if (e.altKey && !e.shiftKey && (key === "1" || e.code === "Digit1")) {
    return "preview-fit";
  }
  if (e.altKey && !e.shiftKey && (key === "2" || e.code === "Digit2")) {
    return "preview-desktop";
  }
  if (e.altKey && !e.shiftKey && (key === "3" || e.code === "Digit3")) {
    return "preview-tablet";
  }
  if (e.altKey && !e.shiftKey && (key === "4" || e.code === "Digit4")) {
    return "preview-phone";
  }
  if (e.altKey && !e.shiftKey && (key === "5" || e.code === "Digit5")) {
    return "preview-custom";
  }
  if (e.altKey && !e.shiftKey && (key === "r" || e.code === "KeyR")) {
    return "preview-rotate";
  }
  if (e.altKey) {
    return undefined;
  }
  if (key === "tab" && e.ctrlKey) {
    return e.shiftKey ? "previous-tab" : "next-tab";
  }
  if (e.shiftKey) {
    return (
      {
        w: "close-window",
        s: "save-as",
        t: "document-tools",
        j: "document-chat",
        g: "toggle-canvas",
        d: "appearance",
        p: "print",
        f: "global-search",
        e: "export",
        "[": "previous-tab",
        "{": "previous-tab",
        "]": "next-tab",
        "}": "next-tab",
        "+": "zoom-in",
        "=": "zoom-in",
      } as Record<string, string>
    )[key];
  }
  if (key === "b" && opts?.editable) {
    return undefined;
  }
  if (key === "a" && opts?.editable) {
    return undefined;
  }
  return (
    {
      a: "select-all",
      t: "new-tab",
      w: "close-tab",
      o: "open-file",
      s: "save",
      k: "command-palette",
      p: "quick-switcher",
      "\\": "toggle-split",
      f: "find",
      g: "find-next",
      e: "toggle-edit",
      i: "file-info",
      b: "toggle-sidebar",
      "=": "zoom-in",
      "+": "zoom-in",
      "-": "zoom-out",
      "0": "actual-size",
      ",": "settings",
      "/": "shortcuts",
    } as Record<string, string>
  )[key];
}

export function fuzzyScore(query: string, text: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const target = text.toLowerCase();

  // Exact or substring matches rank highest.
  if (target === q) return 1000;
  const subIdx = target.indexOf(q);
  if (subIdx === 0) return 500 - target.length * 0.1;
  if (subIdx > 0) {
    const prev = target[subIdx - 1];
    const wordStart = prev === " " || prev === "/" || prev === "-" || prev === "_" || prev === ".";
    return (wordStart ? 360 : 240) - subIdx - target.length * 0.05;
  }

  // Ordered subsequence match with bonus for consecutive chars and word boundaries.
  let qi = 0;
  let score = 0;
  let consecutive = 0;
  for (let ti = 0; ti < target.length && qi < q.length; ti++) {
    if (target[ti] === q[qi]) {
      consecutive += 1;
      const prev = ti > 0 ? target[ti - 1] : " ";
      const boundary = prev === " " || prev === "/" || prev === "-" || prev === "_" || prev === ".";
      score += 10 + consecutive * 6 + (boundary ? 12 : 0);
      qi += 1;
    } else {
      consecutive = 0;
    }
  }
  if (qi < q.length) return -1;
  return score - target.length * 0.05;
}

export function reorderTabs<T extends { id: string }>(
  tabs: T[],
  fromId: string,
  toId: string
): T[] {
  if (fromId === toId) return tabs;
  const fromIdx = tabs.findIndex((t) => t.id === fromId);
  const toIdx = tabs.findIndex((t) => t.id === toId);
  if (fromIdx < 0 || toIdx < 0) return tabs;
  const next = tabs.slice();
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}
