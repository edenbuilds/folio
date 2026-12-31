export const TAB_DRAG_MIME = "application/x-folio-tab";

export interface ShortcutEventLike {
  key: string;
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
  if (e.metaKey && e.ctrlKey && !e.shiftKey && key === "s") {
    return "toggle-sidebar";
  }
  if (key === "tab" && e.ctrlKey) {
    return e.shiftKey ? "previous-tab" : "next-tab";
  }
  if (e.shiftKey) {
    return (
      {
        w: "close-window",
        s: "save-as",
        g: "find-previous",
        d: "appearance",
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
  return (
    {
      t: "new-tab",
      w: "close-tab",
      o: "open-file",
      s: "save",
      p: "print",
      f: "find",
      g: "find-next",
      e: "toggle-edit",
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
