import { useDeferredValue, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { JsonTree } from "../components/JsonTree";
import { JsonSchemaPanel, pickText } from "../components/JsonSchemaPanel";
import { CheckIcon, MoreHorizontalIcon, RedoIcon, UndoIcon } from "../components/Icons";
import { copyTextToClipboard } from "../lib/clipboard";
import { jsonToCsv } from "../lib/docTools";
import { formatError, uint8ToBase64 } from "../lib/format";
import { csvToXlsx, importJsonTable, promptSaveAs, saveJson, writeBinaryFile } from "../lib/ipc";
import { isRecord, jsonPath, jsonToYaml, layoutJson, parseJsonWithLocation, replaceJsonLeaf, sourceReader, yamlToJson } from "../lib/jsonTools";
import { performScopedSelectAll } from "../lib/selectAll";
import type { EditorSaveHandle } from "../types/document";

export interface JsonHandle extends EditorSaveHandle {
  reveal: (key: string) => void;
  find: () => void;
  convert: () => void;
}

interface Props {
  ref: Ref<JsonHandle>;
  docId: string;
  name: string;
  raw: string;
  editable: boolean;
  initialQuery: string;
  onChange: (raw: string, keys: string[], count: number, valid: boolean) => void;
  notify: (message: string) => void;
}

const modes = ["Tree", "Raw", "Split"] as const;

export function JsonViewer({ ref, docId, name, raw, editable, initialQuery, onChange, notify }: Props) {
  const result = useMemo(() => parseJsonWithLocation(raw), [raw]);
  const [mode, setMode] = useState<typeof modes[number]>(result.ok ? "Tree" : "Raw");
  const [order, setOrder] = useState<"original" | "asc" | "desc">("original");
  const [query, setQuery] = useState(initialQuery);
  const filter = useDeferredValue(query);
  const [schema, setSchema] = useState(false);
  const [expansion, setExpansion] = useState({ depth: 2 });
  const [target, setTarget] = useState<{ path: string }>();
  const [menu, setMenu] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const version = useRef(0);
  const undo = useRef<string[]>([]);
  const redo = useRef<string[]>([]);
  const text = useRef<HTMLTextAreaElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const menuRoot = useRef<HTMLDivElement>(null);
  const source = useMemo(() => sourceReader(raw), [raw]);
  const valid = result.ok;
  const value = valid ? result.value : null;
  const count = Array.isArray(value) ? value.length : isRecord(value) ? Object.keys(value).length : 1;

  useEffect(() => { setQuery(initialQuery); }, [initialQuery]);
  useEffect(() => {
    if (!menu && !moreOpen) return;
    const close = (e: PointerEvent) => {
      if (!menuRoot.current?.contains(e.target as Node)) {
        setMenu(false);
        setMoreOpen(false);
      }
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menu, moreOpen]);

  useImperativeHandle(ref, () => ({
    save: saveAsPath => saveJson(docId, raw, saveAsPath),
    find: () => { search.current?.focus(); search.current?.select(); },
    convert: () => setMenu(true),
    reveal: key => {
      if (mode === "Raw") setMode("Split");
      setQuery("");
      setExpansion({ depth: 2 });
      setTarget({ path: jsonPath("$", key) });
    },
  }));

  function commit(next: string, history = true) {
    if (!editable || raw === next) return;
    version.current++;
    if (history) {
      undo.current.push(raw);
      if (undo.current.length > Math.min(100, Math.max(2, 16000000 / raw.length))) undo.current.shift();
      redo.current = [];
    }
    setError("");
    const parsed = parseJsonWithLocation(next);
    const v = parsed.ok ? parsed.value : null;
    const keys = isRecord(v) ? Object.keys(v) : [];
    onChange(next, keys, Array.isArray(v) ? v.length : keys.length, parsed.ok);
  }

  function travel(back: boolean) {
    const next = (back ? undo : redo).current.pop();
    if (next === undefined) return;
    (back ? redo : undo).current.push(raw);
    commit(next, false);
  }

  function jump(offset: number, length = 1) {
    if (mode === "Tree") setMode("Raw");
    requestAnimationFrame(() => {
      const el = text.current;
      if (!el) return;
      el.focus();
      const caret = raw.slice(0, offset).replace(/\r\n/g, "\n").length;
      el.setSelectionRange(caret, caret + length);
      const line = raw.slice(0, offset).split(/\r\n?|\n/).length;
      el.scrollTop = Math.max(0, (line - 2) * parseFloat(getComputedStyle(el).lineHeight));
    });
  }

  async function convert(action: string) {
    const start = version.current;
    const applyImport = (next: string) => {
      if (start !== version.current) throw Error("Document changed while importing. Try again.");
      commit(next);
      setMode("Raw");
    };
    setMenu(false);
    setBusy(true);
    setError("");
    try {
      if (action === "Import YAML") {
        const yaml = await pickText(["yaml", "yml"]);
        if (yaml !== null) applyImport(JSON.stringify(yamlToJson(yaml), null, 2));
      } else if (action.startsWith("Import")) {
        const path = await open({ filters: [{ name: "Table", extensions: ["csv", "tsv", "xlsx"] }] });
        if (path) applyImport(await importJsonTable(path));
      } else {
        const ext = action.slice(7).toLowerCase();
        const table = ext === "yaml" ? null : jsonToCsv(Array.isArray(value) ? raw : "[" + raw + "]");
        if (table && !table.ok) throw Error(table.error);
        const content = table ? table.output : jsonToYaml(value);
        if (!content) throw Error("No columns to export. Use an object or an array of records.");
        const path = await promptSaveAs({ filterName: ext.toUpperCase(), extensions: [ext],
          defaultPath: name.replace(/\.[^.]+$/, "") + "." + ext });
        if (!path) return;
        const bytes = ext === "xlsx" ? await csvToXlsx(content) : uint8ToBase64(new TextEncoder().encode(content));
        await writeBinaryFile(path, bytes, true);
        notify("Saved " + ext.toUpperCase());
      }
    } catch (e) { setError(formatError(e)); }
    finally { setBusy(false); }
  }

  const noun = Array.isArray(value) ? "item" : isRecord(value) ? "key" : "node";
  return <section className="json-viewer mode-stage is-locked-stage" aria-label="JSON editor"
    onKeyDown={e => {
      if (e.key === "Escape") { setMenu(false); setMoreOpen(false); }
      const isTextControl =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "a" && !isTextControl) {
        e.preventDefault();
        e.stopPropagation();
        performScopedSelectAll(document);
        return;
      }
      if (editable && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" &&
        (e.target === text.current || !isTextControl)) {
        e.preventDefault();
        travel(!e.shiftKey);
      }
    }}>
    <div className="json-toolbar">
      <div role="group" aria-label="View" className="json-segments">
        <span style={{ transform: "translateX(" + modes.indexOf(mode) * 100 + "%)" }} />
        {modes.map(m => <button key={m} aria-pressed={m === mode} onClick={() => setMode(m)}>{m}</button>)}
      </div>
      <input ref={search} type="search" className="mac-search" aria-label="Search or filter JSON"
        placeholder={mode === "Raw" ? "Find in raw text" : "Filter keys or values"} value={query}
        onChange={e => { setTarget(undefined); setQuery(e.target.value); setError(""); }}
        onKeyDown={e => {
          if (e.key === "Escape") setQuery("");
          if (e.key !== "Enter" || !query || mode === "Tree") return;
          const start = text.current?.selectionEnd ?? 0;
          const source = raw.toLowerCase();
          const q = query.toLowerCase();
          let index = source.indexOf(q, start);
          if (index < 0) index = source.indexOf(q);
          if (index < 0) setError("No text matches.");
          else jump(index, query.length);
        }} />
      <div className="viewer-more-wrap" ref={menuRoot}>
        <button
          type="button"
          className={`mac-btn pill-tool ${moreOpen || menu ? "active" : ""}`}
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          aria-label="More JSON actions"
          title="More JSON actions"
          onClick={() => {
            setMenu(false);
            setMoreOpen((v) => !v);
          }}
        >
          <MoreHorizontalIcon />
        </button>
        {moreOpen && (
          <div className="viewer-more-menu" role="menu" aria-label="JSON actions">
            {mode !== "Raw" && (
              <>
                <div className="viewer-more-menu-label">Sort keys</div>
                <div className="popover-item">
                  <select
                    className="mac-select"
                    aria-label="Key sort"
                    value={order}
                    onChange={(e) => setOrder(e.target.value as typeof order)}
                    style={{ width: "100%" }}
                  >
                    <option value="original">Original order</option>
                    <option value="asc">A-Z</option>
                    <option value="desc">Z-A</option>
                  </select>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  disabled={!valid}
                  onClick={() => {
                    setExpansion({ depth: Infinity });
                    setMoreOpen(false);
                  }}
                >
                  <span>Expand all</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  disabled={!valid}
                  onClick={() => {
                    setQuery("");
                    setExpansion({ depth: 0 });
                    setMoreOpen(false);
                  }}
                >
                  <span>Collapse all</span>
                </button>
                <div className="popover-sep" role="separator" />
              </>
            )}
            {editable && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  disabled={!valid}
                  onClick={() => {
                    commit(layoutJson(raw, true));
                    setMoreOpen(false);
                  }}
                >
                  <span>Format JSON</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  disabled={!valid}
                  onClick={() => {
                    commit(layoutJson(raw, false));
                    setMoreOpen(false);
                  }}
                >
                  <span>Minify JSON</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  disabled={!undo.current.length}
                  onClick={() => {
                    travel(true);
                    setMoreOpen(false);
                  }}
                >
                  <UndoIcon />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  disabled={!redo.current.length}
                  onClick={() => {
                    travel(false);
                    setMoreOpen(false);
                  }}
                >
                  <RedoIcon />
                  <span>Redo</span>
                </button>
                <div className="popover-sep" role="separator" />
              </>
            )}
            <button
              type="button"
              role="menuitem"
              className={`popover-item ${schema ? "is-active" : ""}`}
              onClick={() => {
                setSchema(!schema);
                setMoreOpen(false);
              }}
            >
              <span>{schema ? "Hide Schema" : "Show Schema"}</span>
            </button>
            <div className="popover-sep" role="separator" />
            <div className="viewer-more-menu-label">Convert</div>
            {["Export CSV", "Export XLSX", "Export YAML", "Import YAML", "Import CSV / XLSX"].map((action) => (
              <button
                key={action}
                type="button"
                role="menuitem"
                className="popover-item"
                disabled={busy || (action.startsWith("Import") ? !editable : !valid)}
                title={action.startsWith("Import") ? "Replace the draft with the selected file. XLSX uses the first sheet." : action}
                onClick={() => {
                  setMoreOpen(false);
                  void convert(action);
                }}
              >
                <span>{action}</span>
              </button>
            ))}
          </div>
        )}
        {menu && (
          <div className="viewer-more-menu" role="menu" aria-label="Convert JSON">
            {["Export CSV", "Export XLSX", "Export YAML", "Import YAML", "Import CSV / XLSX"].map((action) => (
              <button
                key={action}
                type="button"
                role="menuitem"
                className="popover-item"
                disabled={action.startsWith("Import") ? !editable : !valid}
                onClick={() => void convert(action)}
              >
                <span>{action}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
    {error && <button className="json-message is-error" onClick={() => setError("")}>{error}</button>}
    {schema && <JsonSchemaPanel result={result} />}
    {result.ok ? <div className="json-message" role="status">
      <CheckIcon /> Valid JSON · {count} {noun}{count !== 1 && "s"}
    </div> : <button className="json-message is-error" onClick={() => jump(result.offset)}>
      Line {result.line}, Col {result.column} · {result.message} · Jump to error
    </button>}
    <div className="json-panes">
      {mode !== "Raw" && valid && <JsonTree value={value} source={source} query={filter} expansion={expansion}
        order={order} target={target} fullText={raw} edit={editable ? (keys, next) => commit(replaceJsonLeaf(raw, keys, next)) : undefined}
        copy={(content, label) => void copyTextToClipboard(content).then(() => notify("Copied " + label),
          () => setError("Clipboard permission denied."))} />}
      {(mode !== "Tree" || !valid) && <textarea ref={text} className="json-raw" data-doc-select-root="true" aria-label="Raw JSON" spellCheck={false}
        autoCapitalize="off" autoCorrect="off" wrap="off" readOnly={!editable} value={raw}
        onChange={e => commit(e.target.value)} />}
    </div>
  </section>;
}
