import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { base64ToUint8, formatError } from "../lib/format";
import { readBinaryFile } from "../lib/ipc";
import { parseJsonWithLocation, type JsonResult } from "../lib/jsonTools";

export async function pickText(extensions: string[]) {
  const path = await open({ multiple: false, filters: [{ name: extensions[0].toUpperCase(), extensions }] });
  if (!path) return null;
  return new TextDecoder("utf-8", { fatal: true }).decode(base64ToUint8(await readBinaryFile(path)));
}

type Issue = { path: string; message: string };
export function JsonSchemaPanel({ result }: { result: JsonResult }) {
  const [schema, setSchema] = useState("");
  const [status, setStatus] = useState("");
  const [errors, setErrors] = useState<Issue[]>([]);
  useEffect(() => {
    setErrors([]);
    if (!result.ok) {
      setStatus("Invalid JSON at Line " + result.line + ", Col " + result.column + ". " + result.message);
      return;
    }
    if (!schema.trim()) { setStatus("Paste a schema or choose a JSON file."); return; }
    const parsed = parseJsonWithLocation(schema);
    if (!parsed.ok) {
      setStatus("Invalid schema at Line " + parsed.line + ", Col " + parsed.column + ". " + parsed.message);
      return;
    }
    // Run user-supplied patterns away from the main thread and bound execution.
    setStatus("Validating...");
    const worker = new Worker(new URL("../lib/schema.worker.ts", import.meta.url), { type: "module" });
    const timeout = setTimeout(() => { worker.terminate(); setStatus("Validation timed out. Check the schema patterns."); }, 4000);
    worker.onmessage = ({ data }: MessageEvent<Issue[]>) => {
      clearTimeout(timeout);
      setErrors(data);
      setStatus(data.length ? "Failed (" + data.length + ")" : "Schema passed");
      worker.terminate();
    };
    worker.onerror = () => { clearTimeout(timeout); setStatus("Could not validate this schema."); };
    worker.postMessage({ value: result.value, schema: parsed.value });
    return () => { clearTimeout(timeout); worker.terminate(); };
  }, [schema, result]);
  return <section className="json-schema" aria-label="JSON Schema">
    <div className="drawer-row">
      <strong>JSON Schema</strong>
      <button className="mac-btn" onClick={() => void pickText(["json"]).then(text => {
        if (text !== null) setSchema(text);
      }).catch(e => setStatus(formatError(e)))}>Choose file...</button>
    </div>
    <textarea aria-label="Schema" className="tool-textarea is-mono" rows={4} spellCheck={false}
      placeholder='{"type": "object"}' value={schema} onChange={e => setSchema(e.target.value)} />
    <strong role="status">{status}</strong>
    {errors.map(({ path, message }, i) => <div key={i}><code>{path}</code> {message}</div>)}
  </section>;
}
