import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { fuzzyScore } from "../lib/navigation";
import { SearchIcon } from "./Icons";

export type PaletteMode = "commands" | "switcher";
export type PaletteCategory = "All" | "Actions" | "View" | "Tools" | "Export" | "Files";

const PALETTE_CATEGORIES: PaletteCategory[] = ["All", "Actions", "View", "Tools", "Export", "Files"];

export interface PaletteItem {
  id: string;
  group: string;
  category?: Exclude<PaletteCategory, "All">;
  label: string;
  hint?: string;
  keywords?: string;
  icon?: ReactNode;
  shortcut?: string[];
  active?: boolean;
  onSelect: () => void;
}

function inferCategory(item: PaletteItem): Exclude<PaletteCategory, "All"> {
  if (item.category) return item.category;
  if (item.group === "Open Tabs" || item.group === "Recent Files" || item.group === "Sample Files") {
    return "Files";
  }
  const id = item.id.toLowerCase();
  if (id.includes("export") || id.includes("print") || id.includes("html")) return "Export";
  if (id.includes("split") || id.includes("focus") || id.includes("sidebar") || id.includes("appearance") || id.includes("zoom") || id.includes("thumbs")) {
    return "View";
  }
  if (id.includes("settings") || id.includes("shortcuts") || id.includes("ai") || id.includes("global-search")) {
    return "Tools";
  }
  return "Actions";
}

interface Props {
  open: boolean;
  mode: PaletteMode;
  items: PaletteItem[];
  onClose: () => void;
  onSwitchMode?: (mode: PaletteMode) => void;
}

const GROUP_ORDER_COMMANDS = ["Actions", "Open Tabs", "Recent Files"];
const GROUP_ORDER_SWITCHER = ["Open Tabs", "Recent Files", "Sample Files"];

export function CommandPalette({ open, mode, items, onClose, onSwitchMode }: Props) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<PaletteCategory>("All");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCategory(mode === "switcher" ? "Files" : "All");
    setActiveIndex(0);
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [open, mode]);

  const grouped = useMemo(() => {
    const q = query.trim();
    const order = mode === "commands" ? GROUP_ORDER_COMMANDS : GROUP_ORDER_SWITCHER;

    const scored: Array<{ item: PaletteItem; score: number }> = [];
    for (const item of items) {
      if (category !== "All" && inferCategory(item) !== category) {
        continue;
      }
      if (!q) {
        scored.push({ item, score: 1 });
        continue;
      }
      const labelScore = fuzzyScore(q, item.label);
      const hintScore = item.hint ? fuzzyScore(q, item.hint) * 0.72 : -1;
      const kwScore = item.keywords ? fuzzyScore(q, item.keywords) * 0.65 : -1;
      const best = Math.max(labelScore, hintScore, kwScore);
      if (best > 0) {
        scored.push({ item, score: best });
      }
    }

    const groupMap = new Map<string, Array<{ item: PaletteItem; score: number }>>();
    for (const entry of scored) {
      const list = groupMap.get(entry.item.group);
      if (list) list.push(entry);
      else groupMap.set(entry.item.group, [entry]);
    }

    const sections: Array<{ title: string; items: PaletteItem[] }> = [];
    const seenGroups = new Set<string>();
    for (const g of order) {
      const entries = groupMap.get(g);
      if (!entries || entries.length === 0) continue;
      seenGroups.add(g);
      if (q) {
        entries.sort((a, b) => b.score - a.score);
      }
      sections.push({ title: g, items: entries.map((e) => e.item) });
    }
    for (const [g, entries] of groupMap.entries()) {
      if (seenGroups.has(g) || entries.length === 0) continue;
      if (q) entries.sort((a, b) => b.score - a.score);
      sections.push({ title: g, items: entries.map((e) => e.item) });
    }
    return sections;
  }, [items, query, mode, category]);

  const flatItems = useMemo(
    () => grouped.flatMap((section) => section.items),
    [grouped]
  );

  const clampedIndex = flatItems.length > 0 ? Math.min(activeIndex, flatItems.length - 1) : 0;

  useEffect(() => {
    setActiveIndex(0);
  }, [query, mode, category]);

  useEffect(() => {
    if (!open) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>("[data-palette-active='true']");
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [clampedIndex, open, flatItems.length]);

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

  const runItem = (item: PaletteItem | undefined) => {
    if (!item) return;
    onClose();
    item.onSelect();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (flatItems.length === 0) return;
      setActiveIndex((i) => (i + 1) % flatItems.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (flatItems.length === 0) return;
      setActiveIndex((i) => (i - 1 + flatItems.length) % flatItems.length);
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      runItem(flatItems[clampedIndex]);
    } else if (e.key === "Tab" && onSwitchMode && !e.shiftKey) {
      e.preventDefault();
      onSwitchMode(mode === "commands" ? "switcher" : "commands");
    }
  };

  const title = mode === "commands" ? "Command Palette" : "Quick Switcher";
  const placeholder =
    mode === "commands"
      ? "Type a command, tab, or recent file..."
      : "Jump to open tab, recent file, or sample...";

  let runningIdx = 0;

  return (
    <div
      className={`palette-backdrop ${open ? "is-open" : ""}`}
      aria-hidden={!open}
      inert={!open}
      onClick={onClose}
    >
      <div
        className={`palette-card ${open ? "is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="palette-input-row">
          <span className="palette-search-icon" aria-hidden="true">
            <SearchIcon size={15} />
          </span>
          <input
            ref={inputRef}
            type="text"
            className="palette-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder={placeholder}
            aria-label={title}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
          {onSwitchMode && (
            <button
              type="button"
              className="palette-mode-pill"
              onClick={() => onSwitchMode(mode === "commands" ? "switcher" : "commands")}
              title={
                mode === "commands"
                  ? "Switch to Quick Switcher (Tab)"
                  : "Switch to Command Palette (Tab)"
              }
            >
              {mode === "commands" ? "Commands" : "Files"}
            </button>
          )}
        </div>

        <div className="palette-category-bar" role="group" aria-label="Filter by category">
          {PALETTE_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              aria-pressed={category === cat}
              className={`filter-pill ${category === cat ? "is-active" : ""}`}
              onClick={() => {
                setCategory(cat);
                inputRef.current?.focus();
              }}
            >
              {cat}
            </button>
          ))}
        </div>

        <div ref={listRef} className="palette-list" role="listbox" aria-label={title}>
          {grouped.length === 0 ? (
            <div className="palette-empty">
              {query.trim()
                ? `No matching ${mode === "commands" ? "commands or files" : "files"} for "${query.trim()}"`
                : `No items in ${category}.`}
            </div>
          ) : (
            grouped.map((section) => (
              <div key={section.title} className="palette-group" role="group" aria-label={section.title}>
                <div className="palette-group-label">{section.title}</div>
                {section.items.map((item) => {
                  const idx = runningIdx++;
                  const isActive = idx === clampedIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      data-palette-active={isActive ? "true" : undefined}
                      className={`palette-row ${isActive ? "is-active" : ""}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => runItem(item)}
                    >
                      <span className="palette-row-icon" aria-hidden="true">
                        {item.icon}
                      </span>
                      <span className="palette-row-copy">
                        <span className="palette-row-label">{item.label}</span>
                        {item.hint && <span className="palette-row-hint">{item.hint}</span>}
                      </span>
                      {item.active && <span className="palette-active-dot" aria-label="Active" />}
                      {item.shortcut && item.shortcut.length > 0 && (
                        <span className="palette-row-keys" aria-hidden="true">
                          {item.shortcut.map((k) => (
                            <kbd key={k} className="kbd-pill">
                              {k}
                            </kbd>
                          ))}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="palette-footer">
          <span className="palette-footer-hints">
            <span>
              <kbd className="kbd-pill">Up</kbd>
              <kbd className="kbd-pill">Down</kbd> Navigate
            </span>
            <span>
              <kbd className="kbd-pill">Enter</kbd> Run
            </span>
            <span>
              <kbd className="kbd-pill">Tab</kbd> {mode === "commands" ? "Files" : "Commands"}
            </span>
          </span>
          <span className="palette-footer-hints">
            <kbd className="kbd-pill">Esc</kbd> Close
          </span>
        </div>
      </div>
    </div>
  );
}
