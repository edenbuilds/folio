import { useEffect } from "react";
import { CloseIcon } from "./Icons";

interface ShortcutItem {
  keys: string[];
  label: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutItem[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "Files & Tabs",
    items: [
      { keys: ["Cmd", "O"], label: "Open file" },
      { keys: ["Cmd", "P"], label: "Quick Switcher" },
      { keys: ["Cmd", "Shift", "E"], label: "Export document as..." },
      { keys: ["Cmd", "T"], label: "New Welcome tab" },
      { keys: ["Cmd", "W"], label: "Close active tab" },
      { keys: ["Cmd", "1-9"], label: "Switch to tab 1 to 9" },
      { keys: ["Ctrl", "Tab"], label: "Cycle to next tab" },
      { keys: ["Cmd", "Shift", "]"], label: "Next tab" },
      { keys: ["Cmd", "Shift", "["], label: "Previous tab" },
      { keys: ["Cmd", "Shift", "P"], label: "Print / Save as PDF" },
    ],
  },
  {
    title: "Editing & Saving",
    items: [
      { keys: ["Cmd", "E"], label: "Toggle Edit / Read mode" },
      { keys: ["Cmd", "S"], label: "Save current file" },
      { keys: ["Cmd", "Shift", "S"], label: "Save As" },
      { keys: ["Cmd", "Z"], label: "Undo (in edit mode)" },
      { keys: ["Cmd", "Shift", "Z"], label: "Redo (in edit mode)" },
    ],
  },
  {
    title: "Navigation & Workspace",
    items: [
      { keys: ["Cmd", "K"], label: "Command Palette" },
      { keys: ["Cmd", "\\"], label: "Toggle Split View" },
      { keys: ["Cmd", "Shift", "G"], label: "Toggle Workspace Canvas" },
      { keys: ["Cmd", "Option", "F"], label: "Toggle Focus / Zen Mode" },
      { keys: ["Cmd", "F"], label: "Find in document" },
      { keys: ["Cmd", "Shift", "F"], label: "Search open tabs or folder" },
      { keys: ["Enter"], label: "Next match" },
      { keys: ["Shift", "Enter"], label: "Previous match" },
      { keys: ["Cmd", "G"], label: "Next match" },
      { keys: ["Cmd", "Option", "G"], label: "Jump to page, slide, row, or heading" },
      { keys: ["Cmd", "Ctrl", "S"], label: "Toggle document sidebar" },
      { keys: ["Cmd", "B"], label: "Toggle sidebar (outside edit mode)" },
    ],
  },
  {
    title: "View & Quick Look",
    items: [
      { keys: ["Cmd", "Shift", "Enter"], label: "Present current slide (also F5)" },
      { keys: ["Space"], label: "Scroll page, next slide, or toggle image fit" },
      { keys: ["Shift", "Space"], label: "Scroll up or previous slide" },
      { keys: ["Cmd", "+"], label: "Zoom in" },
      { keys: ["Cmd", "-"], label: "Zoom out" },
      { keys: ["Cmd", "0"], label: "Reset zoom to 100%" },
      { keys: ["Cmd", "Shift", "D"], label: "Cycle Light / Dark / System theme" },
      { keys: ["Cmd", ","], label: "Open Settings drawer" },
      { keys: ["Cmd", "Shift", "T"], label: "Toggle Document Tools drawer" },
      { keys: ["Cmd", "Shift", "J"], label: "Chat with Documents" },
      { keys: ["Cmd", "/"], label: "Toggle shortcuts sheet" },
    ],
  },
];

interface Props {
  open: boolean;
  onClose: () => void;
}

export function ShortcutsModal({ open, onClose }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shortcuts-modal-title"
      onClick={onClose}
    >
      <div className="modal-card shortcuts-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="shortcuts-modal-title">Keyboard Shortcuts</h2>
            <p className="modal-subtitle">
              Navigate tabs, documents, and Quick Look actions without touching the mouse.
            </p>
          </div>
          <button
            className="icon-btn"
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            title="Close (Esc)"
          >
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="shortcuts-grid">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.title} className="shortcut-card">
              <h3>{group.title}</h3>
              <ul className="shortcut-list">
                {group.items.map((item) => (
                  <li key={`${group.title}-${item.label}`} className="shortcut-row">
                    <span className="shortcut-desc">{item.label}</span>
                    <span className="shortcut-keys">
                      {item.keys.map((k) => (
                        <kbd key={k} className="kbd-pill">
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="modal-footer">
          <span className="modal-hint">
            Tip: Press <kbd className="kbd-pill">?</kbd> anytime outside an editor to open this guide.
          </span>
          <button className="mac-btn primary" type="button" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
