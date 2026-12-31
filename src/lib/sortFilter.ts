export type SortDirection = "asc" | "desc";

export interface ColumnSort {
  col: number;
  dir: SortDirection;
}

export type ParsedCellValue =
  | { kind: "empty" }
  | { kind: "number"; num: number }
  | { kind: "date"; ts: number }
  | { kind: "text"; text: string };

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

const ISO_DATE_RE = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T\s]\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)?$/;
const US_DATE_RE = /^\d{1,2}\/\d{1,2}\/\d{2,4}$/;
const MONTH_DATE_RE =
  /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{2,4}$/i;

function parseNumeric(trimmed: string): number | null {
  let neg = false;
  let s = trimmed;
  if (s.startsWith("(") && s.endsWith(")")) {
    neg = true;
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/^[$€£¥+\-]\s*/, (match) => {
    if (match.trim().startsWith("-")) neg = !neg;
    return "";
  });
  if (s.endsWith("%")) {
    s = s.slice(0, -1).trim();
  }
  s = s.replace(/,/g, "");
  if (!s) return null;
  if (!/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return neg ? -n : n;
}

function parseDate(trimmed: string): number | null {
  if (!ISO_DATE_RE.test(trimmed) && !US_DATE_RE.test(trimmed) && !MONTH_DATE_RE.test(trimmed)) {
    return null;
  }
  const ts = Date.parse(trimmed);
  return Number.isFinite(ts) ? ts : null;
}

export function parseComparableValue(raw: string): ParsedCellValue {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: "empty" };

  const dateTs = parseDate(trimmed);
  if (dateTs !== null) return { kind: "date", ts: dateTs };

  const num = parseNumeric(trimmed);
  if (num !== null) return { kind: "number", num };

  return { kind: "text", text: trimmed };
}

const KIND_ORDER: Record<Exclude<ParsedCellValue["kind"], "empty">, number> = {
  number: 0,
  date: 1,
  text: 2,
};

/**
 * Compares two string cell values using smart type detection.
 * Empty cells always sort to the bottom regardless of sort direction.
 */
export function compareCellValues(a: string, b: string, dir: SortDirection): number {
  const pa = parseComparableValue(a);
  const pb = parseComparableValue(b);

  if (pa.kind === "empty" && pb.kind === "empty") return 0;
  if (pa.kind === "empty") return 1;
  if (pb.kind === "empty") return -1;

  let cmp = 0;
  if (pa.kind === pb.kind) {
    if (pa.kind === "number" && pb.kind === "number") {
      cmp = pa.num - pb.num;
    } else if (pa.kind === "date" && pb.kind === "date") {
      cmp = pa.ts - pb.ts;
    } else if (pa.kind === "text" && pb.kind === "text") {
      cmp = collator.compare(pa.text, pb.text);
    }
  } else {
    cmp = KIND_ORDER[pa.kind] - KIND_ORDER[pb.kind];
  }

  return dir === "asc" ? cmp : -cmp;
}

/**
 * Cycles sort state for a column: asc -> desc -> none.
 * With shiftKey=true, appends/updates the column in a multi-column sort list.
 */
export function cycleMultiSort(
  current: ColumnSort[],
  col: number,
  shiftKey: boolean
): ColumnSort[] {
  const existingIdx = current.findIndex((s) => s.col === col);

  if (!shiftKey) {
    if (existingIdx === 0 && current.length === 1) {
      return current[0].dir === "asc" ? [{ col, dir: "desc" }] : [];
    }
    return [{ col, dir: "asc" }];
  }

  if (existingIdx === -1) {
    return [...current, { col, dir: "asc" }];
  }

  const existing = current[existingIdx];
  if (existing.dir === "asc") {
    return current.map((s, i) => (i === existingIdx ? { col, dir: "desc" } : s));
  }
  return current.filter((_, i) => i !== existingIdx);
}
