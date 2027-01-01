// Pure page-range parser (zero browser/Vite dependencies so Node tests can import directly).
export interface PageRangeResult {
  ok: true;
  indices: number[];
}

export interface PageRangeError {
  ok: false;
  error: string;
}

/**
 * Parses 1-indexed page ranges like "1-3, 5, 7-9" into sorted, unique 0-indexed page indices.
 * If `totalPages` is provided, rejects out-of-range pages.
 */
export function parsePageRanges(
  spec: string,
  totalPages?: number
): PageRangeResult | PageRangeError {
  const trimmed = spec.trim();
  if (!trimmed) {
    return { ok: false, error: "Enter at least one page or range (for example: 1-3, 5)." };
  }
  if (typeof totalPages === "number" && totalPages <= 0) {
    return { ok: false, error: "Document has no pages." };
  }

  const seen = new Set<number>();
  const parts = trimmed.split(",");
  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) continue;

    const rangeMatch = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < 1) {
        return { ok: false, error: `Invalid page range "${part}". Pages start at 1.` };
      }
      if (start > end) {
        return { ok: false, error: `Invalid range "${part}": start page must be <= end page.` };
      }
      if (typeof totalPages === "number" && end > totalPages) {
        return { ok: false, error: `Page ${end} is out of range (document has ${totalPages} pages).` };
      }
      if (end - start >= 100_000) {
        return { ok: false, error: "Choose at most 100,000 pages per range." };
      }
      for (let p = start; p <= end; p++) {
        seen.add(p - 1);
      }
      continue;
    }

    if (/^\d+$/.test(part)) {
      const page = Number(part);
      if (!Number.isSafeInteger(page) || page < 1) {
        return { ok: false, error: `Invalid page number "${part}". Pages start at 1.` };
      }
      if (typeof totalPages === "number" && page > totalPages) {
        return { ok: false, error: `Page ${page} is out of range (document has ${totalPages} pages).` };
      }
      seen.add(page - 1);
      continue;
    }

    return { ok: false, error: `Could not parse page specification "${part}". Use formats like "1-3, 5, 7-9".` };
  }

  if (seen.size === 0) {
    return { ok: false, error: "No pages matched the specification." };
  }
  const indices = Array.from(seen).sort((a, b) => a - b);
  return { ok: true, indices };
}
