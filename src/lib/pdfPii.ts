export const piiCategories = ["Email", "Phone", "Credit Card", "SSN", "IPv4", "Custom"] as const;
type Category = (typeof piiCategories)[number];
export type PiiCounts = Record<Category, number>;

interface Match {
  category: Category;
  start: number;
  end: number;
}

const patterns: Array<[Category, RegExp]> = [
  ["Email", /[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi],
  ["SSN", /\b\d{3}-\d{2}-\d{4}\b/g],
  ["IPv4", /\b(?:\d{1,3}\.){3}\d{1,3}\b/g],
  // Match complete card columns before an international prefix can consume them.
  ["Credit Card", /\b(?:\d{13,19}|\d{4}(?:[ -]\d{4}){3}(?:[ -]\d{1,3})?)\b(?![ -]\d)/g],
  ["Phone", /\+\d{1,3}[ .-]?(?:\(\d{1,5}\)[ .-]?)?(?:\d[ .-]?){5,13}\d/g],
  ["Phone", /(?:1[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}/g],
  ["Credit Card", /\b\d(?:[ -]?\d){12,18}\b/g],
];

export function findPii(text: string, terms: string[] = []): Match[] {
  const matches: Match[] = [];
  // Exclude recognized numbers from later, broader patterns without moving offsets.
  let remaining = text;
  for (const [category, pattern] of patterns) {
    const source = remaining;
    const chunks: string[] = [];
    let cursor = 0;
    for (const match of source.matchAll(pattern)) {
      const start = match.index;
      const value = match[0];
      const end = start + value.length;
      if (category === "IPv4" && value.split(".").some(n => Number(n) > 255)) continue;
      if (category === "Phone" || category === "Credit Card") {
        const digits = value.replace(/\D/g, "").length;
        const before = source.slice(Math.max(0, start - 32), start);
        if (/\d$/.test(before) || /^[ -]?\d/.test(source.slice(end, end + 2))) continue;
        if (category === "Phone" && (digits < 8 || digits > 15)) continue;
        if (category === "Credit Card") {
          if (before.endsWith("+")) continue;
          // Don't take the trailing groups of an overlong number as a new card.
          if (/\d[ -]$/.test(before) && !/(?:\+[\d ().-]{7,30}|\d{3}[-. ]\d{3}[-. ]\d{4}) $/.test(before)) continue;
        }
      }
      matches.push({ category, start, end });
      chunks.push(source.slice(cursor, start), "#".repeat(value.length));
      cursor = end;
    }
    if (cursor) remaining = chunks.join("") + source.slice(cursor);
  }
  const unique = new Set(terms.map(t => t.trim().toLowerCase()).filter(Boolean));
  for (const term of unique) {
    const literal = new RegExp(term.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&"), "giu");
    for (const match of text.matchAll(literal)) {
      matches.push({ category: "Custom", start: match.index, end: match.index + match[0].length });
    }
  }
  return matches.sort((a, b) => a.start - b.start);
}

export function emptyCounts(): PiiCounts {
  return { Email: 0, Phone: 0, "Credit Card": 0, SSN: 0, IPv4: 0, Custom: 0 };
}

// PDF.js can split a single address or number across several positioned runs.
export function scanTextItems(items: { str: string; hasEOL?: boolean }[], terms: string[]) {
  const counts = emptyCounts();
  const indices = new Set<number>();
  let text = "";
  const spans = items.map(item => {
    const start = text.length;
    text += item.str;
    const end = text.length;
    if (item.hasEOL) text += "\n";
    return { start, end };
  });
  let first = 0;
  for (const match of findPii(text, terms)) {
    counts[match.category]++;
    while (first < spans.length && spans[first].end <= match.start) first++;
    for (let i = first; i < spans.length && spans[i].start < match.end; i++) {
      if (items[i].str.trim()) indices.add(i);
    }
  }
  return { counts, indices };
}
