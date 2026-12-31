import { useEffect, useMemo, useRef } from "react";
import { sanitizeHtml } from "../lib/sanitize";

interface Props {
  html: string;
  searchQuery?: string;
  articleRefOut?: React.RefObject<HTMLElement | null>;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function applyHighlights(root: HTMLElement, query: string): void {
  root.querySelectorAll("mark.folio-find").forEach((el) => {
    const parent = el.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(el.textContent ?? ""), el);
    parent.normalize();
  });

  const q = query.trim();
  if (!q) return;

  const regex = new RegExp(escapeRegExp(q), "gi");
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    if (node instanceof Text && node.nodeValue && regex.test(node.nodeValue)) {
      targets.push(node);
    }
    regex.lastIndex = 0;
    node = walker.nextNode();
  }

  let firstMatch: HTMLElement | null = null;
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
      if (!firstMatch) firstMatch = mark;
      frag.appendChild(mark);
      lastIndex = m.index + m[0].length;
    }
    if (lastIndex < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
    textNode.parentNode?.replaceChild(frag, textNode);
  }

  firstMatch?.scrollIntoView({ behavior: "smooth", block: "center" });
}

export function RichHtmlViewer({ html, searchQuery = "", articleRefOut }: Props) {
  const safeHtml = useMemo(() => sanitizeHtml(html), [html]);
  const internalRef = useRef<HTMLElement>(null);
  const ref = articleRefOut ?? internalRef;

  // Lazy-load KaTeX and Mermaid ONLY when the rendered document actually uses them.
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    let cancelled = false;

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
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "neutral" });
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

    return () => {
      cancelled = true;
    };
  }, [safeHtml, ref]);

  useEffect(() => {
    if (ref.current) {
      applyHighlights(ref.current, searchQuery);
    }
  }, [safeHtml, searchQuery, ref]);

  return (
    <article
      ref={ref}
      className="doc-prose"
      dangerouslySetInnerHTML={{ __html: safeHtml }}
    />
  );
}
