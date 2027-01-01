import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { isRecord, jsonPath } from "../lib/jsonTools";
import { ChevronDownIcon, ChevronRightIcon } from "./Icons";

type Path = Array<string | number>;
type Row = {
  path: string;
  keys: Path;
  value: unknown;
  count: number;
  open: boolean;
  match: boolean;
};

interface Props {
  value: unknown;
  source?: (keys: Path) => string;
  query?: string;
  order?: "original" | "asc" | "desc";
  expansion?: { depth: number };
  target?: { path: string };
  edit?: (keys: Path, literal: string) => void;
  copy: (text: string, label: string) => void;
  fullText?: string;
}

function Leaf({ row, edit, literal }: { row: Row; literal: string; edit: NonNullable<Props["edit"]> }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState(false);
  const cancelled = useRef(false);
  if (!editing) return (
    <button className="json-leaf" title={"Edit " + row.path} onClick={() => { cancelled.current = false; setEditing(true); }}>{literal}</button>
  );
  return <input autoFocus aria-label={"Edit " + row.path} className="json-leaf-edit"
    defaultValue={literal} aria-invalid={error} onFocus={e => e.target.select()}
    title="Enter a JSON value. Press Enter to apply or Escape to cancel."
    onKeyDown={e => {
      if (e.key === "Escape") { e.stopPropagation(); cancelled.current = true; setEditing(false); }
      if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur();
    }}
    onBlur={e => {
      if (cancelled.current || e.currentTarget.value === literal) { setEditing(false); return; }
      const input = e.currentTarget.value;
      if (!input.trim() && typeof row.value !== "string") { setEditing(false); return; }
      try {
        let next = input;
        if (typeof row.value === "string" && !input.startsWith('"')) next = JSON.stringify(input);
        edit(row.keys, next);
        setEditing(false);
        setError(false);
      } catch {
        setError(true);
        e.currentTarget.focus();
      }
    }} />;
}

export function JsonTree({ value, source, query = "", order = "original", expansion, target, edit, copy, fullText }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const [exceptions, setExceptions] = useState(new Set<string>());
  const q = query.trim().toLowerCase();
  useEffect(() => { setExceptions(new Set()); }, [expansion, q, target]);
  useEffect(() => {
    // Focus the tree container on mount when nothing editable holds focus so
    // immediate Cmd+A and keyboard scrolling work without clicking an empty area first.
    const active = document.activeElement;
    if (
      !q &&
      (active === null ||
        active === document.body ||
        active.classList.contains("content-scroll"))
    ) {
      viewport.current?.focus({ preventScroll: true });
    }
  }, [q]);
  const rows = useMemo(() => {
    const result: Row[] = [];
    function visit(v: unknown, path: string, keys: Path, keep = false) {
      const array = Array.isArray(v);
      const group = isRecord(v) || array;
      const children = group ? Object.keys(v) : [];
      const key = keys.at(-1);
      const match = Boolean(q) && ((typeof key === "string" && key.toLowerCase().includes(q)) ||
        (!group && String(v).toLowerCase().includes(q)));
      const start = result.length;
      const open = (Boolean(q) || keys.length < (expansion?.depth ?? 2)) !== exceptions.has(path);
      result.push({ value: v, path, keys, count: children.length, open, match });
      if (group && (open || q)) {
        if (!array && order !== "original") {
          children.sort();
          if (order === "desc") children.reverse();
        }
        for (const name of children) {
          const k = array ? Number(name) : name;
          visit(array ? v[Number(name)] : v[name], jsonPath(path, k), [...keys, k], keep || match);
        }
      }
      if (q && !keep && !match && result.length === start + 1) result.pop();
      else if (!open) result.length = start + 1;
    }
    visit(value, "$", []);
    return result;
  }, [value, order, q, expansion, exceptions]);
  const virtual = useVirtualizer({
    count: rows.length, getScrollElement: () => viewport.current, estimateSize: () => 32, overscan: 10,
  });
  useEffect(() => {
    if (!target || q) return;
    const index = rows.findIndex(row => row.path === target.path);
    if (index >= 0) virtual.scrollToIndex(index, { align: "center" });
  }, [target, q, virtual, rows]);
  useEffect(() => { if (viewport.current) viewport.current.scrollTop = 0; }, [q]);
  return <div className="json-tree" data-doc-select-root="true" ref={viewport} role="region" aria-label="JSON tree" tabIndex={0}
    onCopy={e => {
      if (!fullText || !e.clipboardData) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl && (targetEl.tagName === "INPUT" || targetEl.tagName === "TEXTAREA" || targetEl.isContentEditable)) {
        return;
      }
      const treeEl = viewport.current;
      const sel = window.getSelection();
      if (!treeEl || !sel || sel.rangeCount === 0 || sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      const isFullTreeSelected =
        range.startContainer === treeEl &&
        range.startOffset === 0 &&
        range.endContainer === treeEl &&
        range.endOffset === treeEl.childNodes.length;
      if (isFullTreeSelected) {
        e.clipboardData.setData("text/plain", fullText);
        e.preventDefault();
      }
    }}>
    {!rows.length && <p className="json-message">No matching keys or values.</p>}
    <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
      {virtual.getVirtualItems().map(item => {
        const row = rows[item.index];
        const { path, keys, value: v, count, open } = row;
        const type = v === null ? "null" : Array.isArray(v) ? "array" : typeof v;
        const key = keys.at(-1);
        const label = typeof key === "number" ? "[" + key + "]" : key === "" ? '""' : key ?? "$";
        const branch = type === "array" || type === "object";
        const literal = branch ? "" : source && typeof v === "number" ? source(keys) : JSON.stringify(v);
        return <div key={path} className="json-row" data-highlight={row.match || target?.path === path}
          style={{ transform: "translateY(" + item.start + "px)", paddingLeft: 8 + Math.min(keys.length * 16, 128) }}>
          {count ? <button className="json-key" aria-expanded={open} title={path}
            onContextMenu={e => {
              const sel = window.getSelection();
              if (!sel || sel.isCollapsed || !sel.toString()) {
                const range = document.createRange();
                range.selectNodeContents(e.currentTarget);
                sel?.removeAllRanges();
                sel?.addRange(range);
              }
            }}
            onClick={() => setExceptions(prev => {
              const next = new Set(prev);
              if (next.has(path)) next.delete(path);
              else next.add(path);
              return next;
            })}>
            {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
            <span>{label}</span>
          </button> : <span className="json-key" title={path}>{label}</span>}
          <span className="json-type" data-select-exclude="true">{type}</span>
          {branch ? <span className="json-count" data-select-exclude="true">{count}</span> :
            edit ? <Leaf row={row} edit={edit} literal={literal} /> : <span className="json-leaf" title={literal}>{literal}</span>}
          <div className="json-row-actions" data-select-exclude="true">
            <button onClick={() => copy(path, "path")}>Copy Path</button>
            <button onClick={() => copy(source ? source(keys) : JSON.stringify(v, null, 2), "value")}>Copy Value</button>
          </div>
        </div>;
      })}
    </div>
  </div>;
}
