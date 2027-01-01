import { useMemo, useState } from "react";
import { jsonToYaml, parseJsonWithLocation, yamlToJson } from "../lib/jsonTools";
import { JsonSchemaPanel, pickText } from "./JsonSchemaPanel";

interface Props {
  schema: boolean;
  initial: string;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  copy: (text: string, label: string) => Promise<void>;
  save: (text: string, ext: string) => Promise<void>;
}

export function JsonToolPanel({ schema, initial, busy, run, copy, save }: Props) {
  const [input, setInput] = useState(initial);
  const [yaml, setYaml] = useState(false);
  const [output, setOutput] = useState("");
  const result = useMemo(() => parseJsonWithLocation(input), [input]);
  const ext = yaml ? "json" : "yaml";
  const change = (v: string) => { setInput(v); setOutput(""); };
  return <div className="tool-panel">
    {!schema && <div className="tool-pill-row">
      {["JSON to YAML", "YAML to JSON"].map((label, i) =>
        <button key={label} className={"filter-pill" + (yaml === Boolean(i) ? " is-active" : "")}
          onClick={() => { if (yaml !== Boolean(i)) { setYaml(!yaml); change(output || input); } }}>{label}</button>)}
    </div>}
    <div className="drawer-row">
      <strong>{yaml ? "YAML" : "JSON"} input</strong>
      <button className="mac-btn" disabled={busy} onClick={() => void run(async () => {
        const next = await pickText(yaml ? ["yaml", "yml"] : ["json", "geojson"]);
        if (next !== null) change(next);
      })}>Choose file...</button>
    </div>
    <textarea className="tool-textarea is-mono" aria-label="Data input" spellCheck={false}
      rows={7} value={input} onChange={e => change(e.target.value)} />
    {schema ? <JsonSchemaPanel result={result} /> : <>
      <button className="mac-btn primary" disabled={busy || !input.trim()} onClick={() => void run(async () => {
        if (yaml) setOutput(JSON.stringify(yamlToJson(input), null, 2));
        else if (result.ok) setOutput(jsonToYaml(result.value));
        else throw Error("Line " + result.line + ", Col " + result.column + ". " + result.message);
      })}>Convert</button>
      {output && <>
        <textarea className="tool-textarea is-mono" aria-label="Conversion output" readOnly rows={7} value={output} />
        <div className="tool-action-row">
          <button className="mac-btn" onClick={() => void copy(output, ext.toUpperCase())}>Copy</button>
          <button className="mac-btn primary" disabled={busy} onClick={() => void run(() => save(output, ext))}>Save as .{ext}</button>
        </div>
      </>}
    </>}
  </div>;
}
