import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ChevronDownIcon, ChevronUpIcon, SortNeutralIcon } from "../components/Icons";
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import css from "highlight.js/lib/languages/css";
import go from "highlight.js/lib/languages/go";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { isDarkColorScheme } from "../lib/format";
import { sanitizeHtml } from "../lib/sanitize";
import { compareCellValues } from "../lib/sortFilter";
import type { SearchMatchState, SearchNavigationHandle } from "../types/document";

hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("js", javascript);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("ts", typescript);
hljs.registerLanguage("python", python);
hljs.registerLanguage("py", python);
hljs.registerLanguage("rust", rust);
hljs.registerLanguage("rs", rust);
hljs.registerLanguage("bash", bash);
hljs.registerLanguage("sh", bash);
hljs.registerLanguage("shell", bash);
hljs.registerLanguage("json", json);
hljs.registerLanguage("css", css);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("html", xml);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("yaml", yaml);
hljs.registerLanguage("yml", yaml);
hljs.registerLanguage("go", go);
hljs.registerLanguage("markdown", markdown);
hljs.registerLanguage("md", markdown);

interface Props {
  html: string;
  variant?: "markdown" | "docx";
  searchQuery?: string;
  zoomPercent?: number;
  articleRefOut?: React.RefObject<HTMLElement | null>;
  onMatchStateChange?: (state: SearchMatchState) => void;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function clearHighlights(root: HTMLElement): void {
  root.querySelectorAll("mark.folio-find").forEach((el) => {
    const parent = el.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(el.textContent ?? ""), el);
    parent.normalize();
  });
}

function collectHighlights(root: HTMLElement, query: string): HTMLElement[] {
  clearHighlights(root);

  const q = query.trim();
  if (!q) return [];

  const regex = new RegExp(escapeRegExp(q), "gi");
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    if (node instanceof Text && node.nodeValue && regex.test(node.nodeValue)) {
      const parentEl = node.parentElement;
      if (!parentEl?.closest(".mermaid-diagram")) {
        targets.push(node);
      }
    }
    regex.lastIndex = 0;
    node = walker.nextNode();
  }

  const marks: HTMLElement[] = [];
  for (const textNode of targets) {
    const text = textNode.nodeValue ?? "";
    const frag = document.createDocumentFragment();
    let lastIndex = 0;
    regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
      if (m.index > lastIndex) {
        frag.appendChild(document.createTextNode(text.slice(lastIndex, m.index)));
      }
      const mark = document.createElement("mark");
      mark.className = "folio-find";
      mark.textContent = m[0];
      marks.push(mark);
      frag.appendChild(mark);
      lastIndex = m.index + m[0].length;
    }
    if (lastIndex < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
    textNode.parentNode?.replaceChild(frag, textNode);
  }
  return marks;
}

function highlightCodeBlocks(root: HTMLElement): void {
  const blocks = root.querySelectorAll<HTMLElement>("pre code");
  blocks.forEach((block) => {
    if (block.classList.contains("language-mermaid")) return;
    if (block.dataset.hljsDone === "1") return;
    const langClass = Array.from(block.classList).find((c) => c.startsWith("language-"));
    const lang = langClass ? langClass.slice("language-".length).toLowerCase() : "";
    const raw = block.textContent ?? "";
    if (!raw.trim()) return;
    try {
      if (lang && hljs.getLanguage(lang)) {
        block.innerHTML = hljs.highlight(raw, { language: lang }).value;
        block.classList.add("hljs");
        block.dataset.hljsDone = "1";
      } else {
        const auto = hljs.highlightAuto(raw);
        if (auto.relevance >= 5) {
          block.innerHTML = auto.value;
          block.classList.add("hljs");
          block.dataset.hljsDone = "1";
        }
      }
    } catch {
      // Leave unhighlighted on unexpected input.
    }
  });
}

function enhanceSortableTables(root: HTMLElement): () => void {
  const cleanups: Array<() => void> = [];
  const tables = root.querySelectorAll<HTMLTableElement>("table");

  tables.forEach((table) => {
    const tbody = table.tBodies[0];
    if (!tbody) return;

    let headerRow: HTMLTableRowElement | null = table.tHead?.rows[0] ?? null;
    const bodyRows = Array.from(tbody.rows);
    if (!headerRow && bodyRows.length > 1) {
      const firstRowCells = Array.from(bodyRows[0].cells);
      if (firstRowCells.length > 0 && firstRowCells.every((c) => c.tagName === "TH")) {
        headerRow = bodyRows.shift() ?? null;
      }
    }
    if (!headerRow || bodyRows.length < 2) return;

    const headerCells = Array.from(headerRow.querySelectorAll<HTMLTableCellElement>("th"));
    if (headerCells.length === 0) return;

    const originalRows = [...bodyRows];
    let sortCol: number | null = null;
    let sortDir: "asc" | "desc" | null = null;

    const indicatorRoots = new Map<HTMLElement, Root>();
    const setIndicator = (th: HTMLTableCellElement, dir: "asc" | "desc" | null) => {
      th.setAttribute(
        "aria-sort",
        dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"
      );
      th.classList.toggle("is-sorted", dir !== null);
      const indicator = th.querySelector<HTMLElement>(".table-sort-indicator");
      if (!indicator) return;
      indicator.dataset.dir = dir ?? "none";
      let root = indicatorRoots.get(indicator);
      if (!root) {
        root = createRoot(indicator);
        indicatorRoots.set(indicator, root);
      }
      root.render(
        dir === "asc" ? (
          <ChevronUpIcon />
        ) : dir === "desc" ? (
          <ChevronDownIcon />
        ) : (
          <SortNeutralIcon />
        )
      );
    };

    const applySort = (colIdx: number) => {
      if (sortCol !== colIdx) {
        sortCol = colIdx;
        sortDir = "asc";
      } else if (sortDir === "asc") {
        sortDir = "desc";
      } else {
        sortCol = null;
        sortDir = null;
      }

      headerCells.forEach((cell, idx) => {
        setIndicator(cell, idx === sortCol ? sortDir : null);
      });

      const nextOrder =
        sortCol === null || sortDir === null
          ? originalRows
          : [...originalRows].sort((rowA, rowB) => {
              const textA = rowA.cells[colIdx]?.textContent ?? "";
              const textB = rowB.cells[colIdx]?.textContent ?? "";
              const cmp = compareCellValues(textA, textB, sortDir!);
              if (cmp !== 0) return cmp;
              return originalRows.indexOf(rowA) - originalRows.indexOf(rowB);
            });

      const frag = document.createDocumentFragment();
      nextOrder.forEach((row) => frag.appendChild(row));
      tbody.appendChild(frag);
    };

    headerCells.forEach((th, colIdx) => {
      if (th.dataset.folioSortable === "1") return;
      th.dataset.folioSortable = "1";
      th.tabIndex = 0;
      th.setAttribute("role", "button");
      th.classList.add("table-sortable-th");

      let indicator = th.querySelector<HTMLElement>(".table-sort-indicator");
      if (!indicator) {
        indicator = document.createElement("span");
        indicator.className = "table-sort-indicator";
        indicator.setAttribute("aria-hidden", "true");
        th.appendChild(indicator);
      }
      setIndicator(th, null);

      const onClick = () => applySort(colIdx);
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          applySort(colIdx);
        }
      };

      th.addEventListener("click", onClick);
      th.addEventListener("keydown", onKeyDown);

      cleanups.push(() => {
        th.removeEventListener("click", onClick);
        th.removeEventListener("keydown", onKeyDown);
        delete th.dataset.folioSortable;
        const indicator = th.querySelector<HTMLElement>(".table-sort-indicator");
        if (indicator) {
          const root = indicatorRoots.get(indicator);
          if (root) {
            queueMicrotask(() => root.unmount());
            indicatorRoots.delete(indicator);
          }
        }
      });
    });
  });

  return () => {
    cleanups.forEach((fn) => fn());
  };
}

export const RichHtmlViewer = forwardRef<SearchNavigationHandle, Props>(function RichHtmlViewer(
  {
    html,
    variant = "markdown",
    searchQuery = "",
    zoomPercent = 100,
    articleRefOut,
    onMatchStateChange,
  },
  forwardedRef
) {
  const safeHtml = useMemo(() => sanitizeHtml(html), [html]);
  const internalRef = useRef<HTMLElement>(null);
  const ref = articleRefOut ?? internalRef;
  const marksRef = useRef<HTMLElement[]>([]);
  const activeIdxRef = useRef(0);

  const focusMatch = useCallback(
    (index: number) => {
      const marks = marksRef.current;
      if (marks.length === 0) {
        onMatchStateChange?.({ currentMatch: 0, totalMatches: 0 });
        return;
      }
      const wrapped = ((index % marks.length) + marks.length) % marks.length;
      marks.forEach((m) => m.classList.remove("folio-find-active"));
      const target = marks[wrapped];
      target.classList.add("folio-find-active");
      target.scrollIntoView({ behavior: "smooth", block: "center" });
      activeIdxRef.current = wrapped;
      onMatchStateChange?.({ currentMatch: wrapped + 1, totalMatches: marks.length });
    },
    [onMatchStateChange]
  );

  useImperativeHandle(
    forwardedRef,
    () => ({
      nextMatch: () => focusMatch(activeIdxRef.current + 1),
      prevMatch: () => focusMatch(activeIdxRef.current - 1),
    }),
    [focusMatch]
  );

  // Syntax highlight code blocks, lazy-load KaTeX and Mermaid when needed.
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let cancelled = false;

    highlightCodeBlocks(root);

    const mathNodes = root.querySelectorAll<HTMLElement>("[data-math-style], .math");
    if (mathNodes.length > 0) {
      void Promise.all([import("katex"), import("katex/dist/katex.min.css")]).then(([katexMod]) => {
        if (cancelled) return;
        const katex = katexMod.default;
        mathNodes.forEach((node) => {
          const expr = node.textContent ?? "";
          const displayMode = node.dataset.mathStyle === "display";
          try {
            katex.render(expr, node, { displayMode, throwOnError: false, trust: false });
          } catch {
            // Keep raw expression on malformed math.
          }
        });
      });
    }

    const mermaidBlocks = root.querySelectorAll<HTMLElement>("code.language-mermaid");
    if (mermaidBlocks.length > 0) {
      void import("mermaid").then(async (mod) => {
        if (cancelled) return;
        const mermaid = mod.default;
        const dark = isDarkColorScheme();
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: dark ? "dark" : "neutral",
        });
        for (let i = 0; i < mermaidBlocks.length; i++) {
          if (cancelled) return;
          const codeEl = mermaidBlocks[i];
          const src = codeEl.textContent ?? "";
          try {
            const { svg } = await mermaid.render(`folio-mmd-${i}-${Date.now()}`, src);
            const wrap = document.createElement("div");
            wrap.className = "mermaid-diagram";
            wrap.innerHTML = svg;
            const target = codeEl.closest("pre") ?? codeEl;
            target.replaceWith(wrap);
          } catch {
            // Preserve raw Mermaid source block on syntax error.
          }
        }
      });
    }

    const cleanupTables = enhanceSortableTables(root);

    return () => {
      cancelled = true;
      cleanupTables();
    };
  }, [safeHtml, ref]);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const marks = collectHighlights(root, searchQuery);
    marksRef.current = marks;
    activeIdxRef.current = 0;
    if (marks.length > 0) {
      focusMatch(0);
    } else {
      onMatchStateChange?.({ currentMatch: 0, totalMatches: 0 });
    }
  }, [safeHtml, searchQuery, ref, focusMatch, onMatchStateChange]);

  const zoomStyle = zoomPercent !== 100 ? { zoom: zoomPercent / 100 } : undefined;

  if (variant === "docx") {
    return (
      <div className="docx-stage">
        <article
          ref={ref}
          className="doc-prose docx-page"
          data-doc-select-root="true"
          style={zoomStyle}
          dangerouslySetInnerHTML={{ __html: safeHtml }}
        />
      </div>
    );
  }

  return (
    <article
      ref={ref}
      className="doc-prose markdown-prose"
      data-doc-select-root="true"
      style={zoomStyle}
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
});
