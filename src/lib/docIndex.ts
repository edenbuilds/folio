export type ChatScope = "current" | "open" | "canvas";
type Identity = { docId: string; fileName: string };
export type ProseBlock = { text: string; headingId?: string };
export type IndexSource = Identity & (
  | { kind: "pdf"; pages: string[] }
  | { kind: "markdown" | "docx" | "json"; blocks: ProseBlock[] }
  | { kind: "pptx"; slides: string[] }
  | { kind: "tabular"; sheets: { name: string; text: string }[] }
);

export interface DocCitation extends Identity {
  label: string;
  page?: number;
  snippet?: string;
  slideIndex?: number;
  sheetName?: string;
  headingId?: string;
  headingText?: string;
  headingIndex?: number;
}

export interface DocChunk {
  text: string;
  citation: DocCitation;
  weights: ReadonlyMap<string, number>;
  idf: ReadonlyMap<string, number>;
}

export interface ScoredChunk {
  citation: DocCitation;
  score: number;
  snippet: string;
}

export function selectScope<T extends { id: string }>(
  tabs: T[], scope: ChatScope, activeId: string, canvasIds: string[]
): T[] {
  if (scope === "current") return tabs.filter(tab => tab.id === activeId);
  if (scope !== "canvas" || !canvasIds.length) return tabs;
  const placed = new Set(canvasIds);
  return tabs.filter(tab => placed.has(tab.id));
}

const stopWords = new Set("a an and are as at be by can do does for from how in is it of on or that the this to was were what when where which who why with".split(" "));

function frequencies(text: string) {
  const counts = new Map<string, number>();
  for (const token of text.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? []) {
    if (!stopWords.has(token)) counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return counts;
}

// Unit vectors let each query score a passage with just a sparse dot product.
function normalize(counts: Map<string, number>, idf: ReadonlyMap<string, number>) {
  let squaredLength = 0;
  for (const [term, count] of counts) {
    const weight = (1 + Math.log(count)) * (idf.get(term) ?? 0);
    squaredLength += weight * weight;
    counts.set(term, weight);
  }
  const length = Math.sqrt(squaredLength) || 1;
  for (const [term, weight] of counts) counts.set(term, weight / length);
  return counts;
}

export function buildIndex(sources: IndexSource[]): DocChunk[] {
  const chunks: DocChunk[] = [];
  const idf = new Map<string, number>();
  const vectors: Map<string, number>[] = [];
  function add(raw: string, citation: DocCitation) {
    // Bound very long sheets/sections without crossing a navigation boundary.
    const content = raw.replace(/\s+/g, " ").trim();
    for (let start = 0; start < content.length;) {
      let end = Math.min(start + 4000, content.length);
      if (end < content.length) {
        const space = content.lastIndexOf(" ", end);
        if (space > start + 2000) end = space;
      }
      const text = content.slice(start, end);
      const weights = frequencies(text);
      for (const term of weights.keys()) idf.set(term, (idf.get(term) ?? 0) + 1);
      vectors.push(weights);
      chunks.push({ citation, text, weights, idf });
      start = end + Number(content[end] === " ");
    }
  }

  for (const source of sources) {
    const base = { docId: source.docId, fileName: source.fileName };
    switch (source.kind) {
      case "pdf":
        source.pages.forEach((text, i) => add(text, { ...base, page: i + 1, label: `p. ${i + 1}` }));
        break;
      case "pptx":
        source.slides.forEach((text, slideIndex) => add(text, { ...base, slideIndex, label: `Slide ${slideIndex + 1}` }));
        break;
      case "tabular":
        for (const sheet of source.sheets) {
          if (sheet.text.trim()) add(`${sheet.name} ${sheet.text}`, { ...base, sheetName: sheet.name, label: "Sheet" });
        }
        break;
      default: {
        let citation: DocCitation = { ...base, label: "Section" };
        let section: string[] = [];
        let headingIndex = 0;
        for (const block of source.blocks) {
          if (block.headingId !== undefined) {
            add(section.join(" "), citation);
            section = [];
            citation = { ...base, label: "Section", headingId: block.headingId,
              headingText: block.text, headingIndex: headingIndex++ };
          }
          section.push(block.text);
        }
        add(section.join(" "), citation);
      }
    }
  }
  for (const [term, df] of idf) idf.set(term, 1 + Math.log((1 + chunks.length) / (1 + df)));
  for (const vector of vectors) normalize(vector, idf);
  return chunks;
}

export function queryIndex(chunks: DocChunk[], question: string, topK = 5): ScoredChunk[] {
  if (!chunks.length || topK <= 0) return [];
  const phrase = question.toLowerCase().replace(/\s+/g, " ").trim().replace(/[?.!]+$/, "");
  const query = normalize(frequencies(phrase), chunks[0].idf);
  const hits: ScoredChunk[] = [];
  for (const { weights, text, citation } of chunks) {
    let score = 0;
    let strongest = 0;
    let focus = "";
    for (const [term, weight] of query) {
      const match = (weights.get(term) ?? 0) * weight;
      score += match;
      if (match > strongest) {
        strongest = match;
        focus = term;
      }
    }
    if (!score) continue;
    const lower = text.toLowerCase();
    const exact = lower.indexOf(phrase);
    if (exact >= 0 && phrase.includes(" ")) score += 0.5;
    const position = exact >= 0 ? exact : lower.indexOf(focus);
    const start = Math.max(0, Math.min(position - 90, text.length - 318));
    const snippet = (start ? "…" : "") + text.slice(start, start + 318) + (start + 318 < text.length ? "…" : "");
    hits.push({ citation, snippet, score });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, topK);
}

export function citationLabel(citation: DocCitation) {
  const sheet = citation.sheetName === citation.fileName ? undefined : citation.sheetName;
  const location = citation.headingText || sheet || citation.label;
  return `${citation.fileName} · ${location}`;
}

export function groundedPrompt(question: string, hits: ScoredChunk[]) {
  const excerpts = hits.map(({ citation, snippet }, i) =>
    `[${i + 1}] ${citationLabel(citation).slice(0, 180)}\n${snippet}`
  );
  return `Question: ${question}\n\nSources:\n${excerpts.join("\n\n")}`;
}

export function citedSources(answer: string, hits: ScoredChunk[]) {
  const ids = new Set<number>();
  for (const match of answer.matchAll(/\[(\d+)\]/g)) {
    const id = Number(match[1]);
    if (id >= 1 && id <= hits.length) ids.add(id);
  }
  return [...ids];
}
