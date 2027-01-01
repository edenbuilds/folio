import type { DocKind, HeadingItem, OpenDocumentResponse } from "../types/document";

const SUMMARY_STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "do", "for",
  "from", "has", "have", "he", "her", "his", "how", "i", "if", "in", "into",
  "is", "it", "its", "may", "more", "my", "no", "not", "of", "on", "or",
  "our", "out", "she", "so", "some", "such", "than", "that", "the", "their",
  "them", "then", "there", "these", "they", "this", "to", "up", "was", "we",
  "were", "what", "when", "where", "which", "who", "will", "with", "would",
  "you", "your", "true", "false", "null", "none", "page", "slide", "file",
]);

export interface LocalDocumentSummary {
  headline: string;
  excerpt: string;
  keyHeadings: string[];
  topTerms: string[];
  wordCount: number | null;
  lineCount: number | null;
  structureLine: string;
  metricLabel: string;
  metricValue: string;
}

function stripTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function countWords(text: string): number {
  const matches = text.match(/[\p{L}\p{N}]+/gu);
  return matches ? matches.length : 0;
}

function extractTopTerms(text: string, limit = 6): string[] {
  const freq = new Map<string, number>();
  const tokens = text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  for (const token of tokens) {
    if (SUMMARY_STOP_WORDS.has(token) || /^\d+$/.test(token)) continue;
    freq.set(token, (freq.get(token) ?? 0) + 1);
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([term]) => term);
}

function firstSentenceExcerpt(text: string, maxChars = 190): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= maxChars) return clean;
  const sliced = clean.slice(0, maxChars);
  const lastSpace = sliced.lastIndexOf(" ");
  return `${(lastSpace > 80 ? sliced.slice(0, lastSpace) : sliced).trim()}...`;
}

export function buildLocalSummary(
  doc: OpenDocumentResponse | null,
  opts?: {
    pdfPageCount?: number;
    pdfClassification?: string;
    pdfTableCount?: number;
    pdfText?: string;
  }
): LocalDocumentSummary {
  if (!doc) {
    return {
      headline: "No document loaded",
      excerpt: "Open a file to inspect metadata and generate a local summary.",
      keyHeadings: [],
      topTerms: [],
      wordCount: null,
      lineCount: null,
      structureLine: "Empty tab",
      metricLabel: "Status",
      metricValue: "Idle",
    };
  }

  const kind: DocKind = doc.metadata.kind;
  const headings: HeadingItem[] = doc.metadata.headings ?? [];

  if (doc.initial.kind === "markdown") {
    const raw = doc.initial.rawMarkdown;
    const plain = raw
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/^#+\s*/gm, "")
      .replace(/[*_`~>|]/g, " ")
      .trim();
    const words = countWords(plain);
    const lines = raw ? raw.split(/\r?\n/).length : 0;
    const tableCount = (raw.match(/^\|.*\|\s*$/gm) ?? []).length >= 2 ? 1 : 0;
    const keyHeadings = headings.slice(0, 5).map((h) => h.text).filter(Boolean);
    const structureParts = [`${headings.length} headings`, `${lines.toLocaleString()} lines`];
    if (tableCount > 0) structureParts.push("contains tables");
    return {
      headline: `Markdown document with ${words.toLocaleString()} words`,
      excerpt: firstSentenceExcerpt(plain) || "Empty Markdown document.",
      keyHeadings,
      topTerms: extractTopTerms(plain),
      wordCount: words,
      lineCount: lines,
      structureLine: structureParts.join(" · "),
      metricLabel: "Words",
      metricValue: words.toLocaleString(),
    };
  }

  if (doc.initial.kind === "docx") {
    const plain = stripTags(doc.initial.html);
    const words = countWords(plain);
    const keyHeadings = headings.slice(0, 5).map((h) => h.text).filter(Boolean);
    const tables = (doc.initial.html.match(/<table\b/gi) ?? []).length;
    const structureParts = [`${headings.length} headings`];
    if (tables > 0) structureParts.push(`${tables} ${tables === 1 ? "table" : "tables"}`);
    if (doc.metadata.hasMedia) structureParts.push("embedded media");
    return {
      headline: `Word document with ${words.toLocaleString()} words`,
      excerpt: firstSentenceExcerpt(plain) || "No preview text extracted.",
      keyHeadings,
      topTerms: extractTopTerms(plain),
      wordCount: words,
      lineCount: null,
      structureLine: structureParts.join(" · "),
      metricLabel: "Words",
      metricValue: words.toLocaleString(),
    };
  }

  if (doc.initial.kind === "json") {
    const raw = doc.initial.raw;
    const lines = raw ? raw.split(/\r?\n/).length : 0;
    const keyHeadings = headings.slice(0, 6).map((h) => h.text).filter(Boolean);
    const countLabel = doc.initial.count.toLocaleString();
    const isArray = raw.trimStart().startsWith("[");
    return {
      headline: isArray ? `JSON array with ${countLabel} items` : `JSON object with ${countLabel} top-level keys`,
      excerpt: firstSentenceExcerpt(raw.replace(/\s+/g, " "), 160) || "Empty JSON document.",
      keyHeadings,
      topTerms: keyHeadings.slice(0, 6),
      wordCount: null,
      lineCount: lines,
      structureLine: `${countLabel} ${isArray ? "items" : "keys"} · ${lines.toLocaleString()} lines`,
      metricLabel: isArray ? "Items" : "Keys",
      metricValue: countLabel,
    };
  }

  if (doc.initial.kind === "tabular") {
    const sheets = doc.initial.sheets;
    const totalRows = sheets.reduce((acc, s) => acc + s.rowCount, 0);
    const maxCols = sheets.reduce((acc, s) => Math.max(acc, s.colCount), 0);
    const sheetNames = sheets.slice(0, 5).map((s) => s.name);
    const isSingle = kind === "csv" || kind === "tsv";
    return {
      headline: isSingle
        ? `${kind.toUpperCase()} table with ${totalRows.toLocaleString()} rows`
        : `Workbook with ${sheets.length} ${sheets.length === 1 ? "sheet" : "sheets"}`,
      excerpt: sheets
        .slice(0, 3)
        .map((s) => `${s.name}: ${s.rowCount.toLocaleString()} rows x ${s.colCount} cols`)
        .join(" · "),
      keyHeadings: sheetNames,
      topTerms: sheetNames,
      wordCount: null,
      lineCount: totalRows,
      structureLine: `${sheets.length} ${sheets.length === 1 ? "sheet" : "sheets"} · ${totalRows.toLocaleString()} rows · ${maxCols} cols max`,
      metricLabel: isSingle ? "Rows" : "Sheets",
      metricValue: isSingle ? totalRows.toLocaleString() : String(sheets.length),
    };
  }

  if (doc.initial.kind === "pptx") {
    const slides = doc.initial.slides;
    const titles = slides
      .slice(0, 5)
      .map((s, i) => s.title.trim() || `Slide ${i + 1}`);
    const bodyText = slides
      .flatMap((s) => [
        s.title,
        ...s.textBoxes.flatMap((tb) =>
          tb.paragraphs.flatMap((p) => p.runs.map((r) => r.text))
        ),
        s.notes,
      ])
      .join(" ");
    const words = countWords(bodyText);
    const tableCount = slides.reduce((sum, s) => sum + s.tables.length, 0);
    const parts = [`${slides.length} ${slides.length === 1 ? "slide" : "slides"}`, `${words.toLocaleString()} words`];
    if (tableCount > 0) parts.push(`${tableCount} ${tableCount === 1 ? "table" : "tables"}`);
    if (doc.metadata.hasMedia) parts.push("embedded media");
    return {
      headline: `Presentation with ${slides.length} ${slides.length === 1 ? "slide" : "slides"}`,
      excerpt: firstSentenceExcerpt(titles.join(" · "), 180),
      keyHeadings: titles,
      topTerms: extractTopTerms(bodyText),
      wordCount: words,
      lineCount: null,
      structureLine: parts.join(" · "),
      metricLabel: "Slides",
      metricValue: String(slides.length),
    };
  }

  if (doc.initial.kind === "pdf") {
    const pages = opts?.pdfPageCount ?? 0;
    const cls = opts?.pdfClassification;
    const text = opts?.pdfText ?? "";
    const words = text ? countWords(text) : null;
    const parts: string[] = [];
    if (pages > 0) parts.push(`${pages} ${pages === 1 ? "page" : "pages"}`);
    if (cls) parts.push(cls === "TextBased" ? "Text-based" : cls === "ImageBased" ? "Image-based" : cls);
    if (opts?.pdfTableCount && opts.pdfTableCount > 0) {
      parts.push(`${opts.pdfTableCount} ${opts.pdfTableCount === 1 ? "table" : "tables"}`);
    }
    return {
      headline: pages > 0
        ? `PDF document (${pages} ${pages === 1 ? "page" : "pages"})`
        : "PDF document",
      excerpt:
        firstSentenceExcerpt(text, 190) ||
        (cls === "Scanned"
          ? "Scanned PDF detected. Run OCR or inspect pages to extract text."
          : "Click Inspect PDF in File Info to classify pages and extract text."),
      keyHeadings: [],
      topTerms: text ? extractTopTerms(text) : [],
      wordCount: words,
      lineCount: null,
      structureLine: parts.length > 0 ? parts.join(" · ") : "Portable Document Format",
      metricLabel: "Pages",
      metricValue: pages > 0 ? String(pages) : "Pending",
    };
  }

  if (doc.initial.kind === "image") {
    const dims =
      doc.initial.width && doc.initial.height
        ? `${doc.initial.width} x ${doc.initial.height} px`
        : "Dimensions unavailable";
    return {
      headline: `${doc.initial.formatLabel} image`,
      excerpt: `${doc.initial.mimeType} · ${dims}`,
      keyHeadings: [],
      topTerms: [],
      wordCount: null,
      lineCount: null,
      structureLine: dims,
      metricLabel: "Dimensions",
      metricValue: dims,
    };
  }

  if (doc.initial.kind === "zip") {
    const archive = doc.initial.archive;
    const files = archive.entries.filter((e) => !e.isDir);
    const dirs = archive.entries.filter((e) => e.isDir);
    const extCounts = new Map<string, number>();
    for (const f of files) {
      const ext = f.extension || "other";
      extCounts.set(ext, (extCounts.get(ext) ?? 0) + 1);
    }
    const topExts = [...extCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5)
      .map(([ext, c]) => `${ext.toUpperCase()} (${c})`);
    return {
      headline: `ZIP archive with ${files.length} ${files.length === 1 ? "file" : "files"}`,
      excerpt: topExts.length > 0 ? `Contains: ${topExts.join(", ")}` : "Empty archive.",
      keyHeadings: files.slice(0, 5).map((f) => f.name),
      topTerms: [...extCounts.keys()].slice(0, 6),
      wordCount: null,
      lineCount: files.length,
      structureLine: `${files.length} files · ${dirs.length} folders`,
      metricLabel: "Entries",
      metricValue: String(files.length),
    };
  }

  return {
    headline: doc.metadata.fileName,
    excerpt: "Local document ready for viewing.",
    keyHeadings: [],
    topTerms: [],
    wordCount: null,
    lineCount: null,
    structureLine: doc.metadata.kind,
    metricLabel: "Type",
    metricValue: doc.metadata.kind.toUpperCase(),
  };
}
