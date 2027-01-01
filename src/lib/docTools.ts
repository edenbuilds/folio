// Clean-room pure TypeScript document utilities inspired by standard omni-tools workflows.
// Zero copyleft or proprietary code copied from any external repository.

export type TextCaseMode =
  | "upper"
  | "lower"
  | "title"
  | "sentence"
  | "camel"
  | "snake"
  | "kebab";

function splitWords(input: string): string[] {
  return input
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_\-\s]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function convertTextCase(text: string, mode: TextCaseMode): string {
  switch (mode) {
    case "upper":
      return text.toUpperCase();
    case "lower":
      return text.toLowerCase();
    case "title":
      return text
        .toLowerCase()
        .replace(/(^|[\s\-_/(\[])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
    case "sentence": {
      const lower = text.toLowerCase();
      return lower.replace(
        /(^\s*|[.!?]\s+|\n+\s*)(\p{L})/gu,
        (_m, prefix: string, ch: string) => prefix + ch.toUpperCase()
      );
    }
    case "camel": {
      const words = splitWords(text);
      return words
        .map((w, i) => {
          const low = w.toLowerCase();
          if (i === 0) return low;
          return low.charAt(0).toUpperCase() + low.slice(1);
        })
        .join("");
    }
    case "snake":
      return splitWords(text)
        .map((w) => w.toLowerCase())
        .join("_");
    case "kebab":
      return splitWords(text)
        .map((w) => w.toLowerCase())
        .join("-");
  }
}

function sortObjectKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeysDeep);
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = Object.create(null);
    const keys = Object.keys(value as Record<string, unknown>).sort((a, b) =>
      a.localeCompare(b)
    );
    for (const k of keys) {
      out[k] = sortObjectKeysDeep((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  return value;
}

export function formatJson(
  input: string,
  options: { mode: "pretty" | "minify"; sortKeys?: boolean }
): { ok: true; output: string } | { ok: false; error: string } {
  const trimmed = input.trim();
  if (!trimmed) {
    return { ok: false, error: "Input JSON is empty." };
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    const value = options.sortKeys ? sortObjectKeysDeep(parsed) : parsed;
    const output =
      options.mode === "pretty"
        ? JSON.stringify(value, null, 2)
        : JSON.stringify(value);
    return { ok: true, output };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid JSON.",
    };
  }
}

function parseDelimitedRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === "\"") {
        if (text[i + 1] === "\"") {
          field += "\"";
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (ch === "\"" && field.length === 0) {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = "";
      i += 1;
      continue;
    }
    if (ch === "\r" && text[i + 1] === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += 2;
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ""));
}

export function csvToJson(
  csv: string,
  delimiter = ","
): { ok: true; output: string; rows: number } | { ok: false; error: string } {
  const trimmed = csv.trim();
  if (!trimmed) {
    return { ok: false, error: "CSV input is empty." };
  }
  if (!delimiter) {
    return { ok: false, error: "Delimiter cannot be empty." };
  }
  const rows = parseDelimitedRows(trimmed, delimiter);
  if (rows.length === 0) {
    return { ok: false, error: "No rows found in CSV input." };
  }
  const headers = rows[0].map((h, idx) => h.trim() || `column_${idx + 1}`);
  const data = rows.slice(1).map((r) => {
    const obj: Record<string, string> = Object.create(null);
    for (let i = 0; i < headers.length; i++) {
      obj[headers[i]] = r[i] ?? "";
    }
    return obj;
  });
  return {
    ok: true,
    output: JSON.stringify(data, null, 2),
    rows: data.length,
  };
}

export function escapeCsvCell(value: unknown, delimiter: string): string {
  const str =
    value === null || value === undefined
      ? ""
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  if (
    str.includes(delimiter) ||
    str.includes("\"") ||
    str.includes("\n") ||
    str.includes("\r")
  ) {
    return `"${str.replace(/"/g, "\"\"")}"`;
  }
  return str;
}

export function jsonToCsv(
  json: string,
  delimiter = ","
): { ok: true; output: string; rows: number } | { ok: false; error: string } {
  const trimmed = json.trim();
  if (!trimmed) {
    return { ok: false, error: "JSON input is empty." };
  }
  if (!delimiter) {
    return { ok: false, error: "Delimiter cannot be empty." };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid JSON.",
    };
  }
  if (!Array.isArray(parsed)) {
    return { ok: false, error: "JSON must be an array of objects to convert to CSV." };
  }
  if (parsed.length === 0) {
    return { ok: true, output: "", rows: 0 };
  }
  const headerSet = new Set<string>();
  for (const item of parsed) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, error: "Every item in the JSON array must be an object." };
    }
    for (const key of Object.keys(item as Record<string, unknown>)) {
      headerSet.add(key);
    }
  }
  const headers = Array.from(headerSet);
  const lines = [
    headers.map((h) => escapeCsvCell(h, delimiter)).join(delimiter),
    ...parsed.map((item) => {
      const record = item as Record<string, unknown>;
      return headers.map((h) => escapeCsvCell(Object.hasOwn(record, h) ? record[h] : "", delimiter)).join(delimiter);
    }),
  ];
  return {
    ok: true,
    output: lines.join("\n"),
    rows: parsed.length,
  };
}

export interface ProcessImageOptions {
  width?: number;
  height?: number;
  lockAspect?: boolean;
  format: "image/png" | "image/jpeg" | "image/webp";
  quality?: number;
}

export interface ProcessImageResult {
  dataUrl: string;
  width: number;
  height: number;
  bytes: number;
  format: "image/png" | "image/jpeg" | "image/webp";
}

function estimateDataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(",");
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

export async function processImageDataUrl(
  sourceDataUrl: string,
  options: ProcessImageOptions
): Promise<ProcessImageResult> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Could not decode the selected image."));
    img.src = sourceDataUrl;
  });

  const srcW = Math.max(1, img.naturalWidth || img.width);
  const srcH = Math.max(1, img.naturalHeight || img.height);
  const lockAspect = options.lockAspect ?? true;

  let targetW = options.width && options.width > 0 ? Math.round(options.width) : srcW;
  let targetH = options.height && options.height > 0 ? Math.round(options.height) : srcH;

  if (lockAspect) {
    if (options.width && !options.height) {
      targetH = Math.max(1, Math.round((targetW * srcH) / srcW));
    } else if (options.height && !options.width) {
      targetW = Math.max(1, Math.round((targetH * srcW) / srcH));
    } else if (options.width && options.height) {
      const ratio = Math.min(options.width / srcW, options.height / srcH);
      targetW = Math.max(1, Math.round(srcW * ratio));
      targetH = Math.max(1, Math.round(srcH * ratio));
    }
  }

  targetW = Math.min(8192, Math.max(1, targetW));
  targetH = Math.min(8192, Math.max(1, targetH));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not create 2D canvas context.");
  }
  if (options.format === "image/jpeg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetW, targetH);
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const q = Math.min(1, Math.max(0.1, options.quality ?? 0.85));
  const dataUrl =
    options.format === "image/png"
      ? canvas.toDataURL(options.format)
      : canvas.toDataURL(options.format, q);

  if (!dataUrl.startsWith("data:" + options.format + ";")) {
    throw Error("This image format is unavailable. Choose PNG or JPEG.");
  }
  return {
    dataUrl,
    width: targetW,
    height: targetH,
    bytes: estimateDataUrlBytes(dataUrl),
    format: options.format,
  };
}
