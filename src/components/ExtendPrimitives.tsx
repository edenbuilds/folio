import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { CloseIcon } from "./Icons";
import type { PdfInspectionReport } from "../types/document";

export function ConfidenceBadge({ confidence }: { confidence: number }) {
  const level = confidence >= 0.85 ? "High" : confidence >= 0.6 ? "Medium" : "Low";
  return <span className="review-confidence" title="Classification confidence">
    <span aria-hidden="true"><i style={{ width: confidence * 100 + "%" }} /></span>
    {level} · {Math.round(confidence * 100)}%
  </span>;
}

export function LayoutBlockChip({ type, count }: { type: keyof PdfInspectionReport["blocks"]; count: number }) {
  return <span className="review-chip">{type[0].toUpperCase() + type.slice(1)} <b>{count}</b></span>;
}

interface CitationProps {
  layer: RefObject<HTMLDivElement | null>;
  page: number;
  snippet: string;
  revision: number;
  dismiss: () => void;
}

export function CitationHighlightOverlay({ layer, page, snippet, revision, dismiss }: CitationProps) {
  const banner = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(8);
  useLayoutEffect(() => {
    const root = layer.current;
    if (!root) return;
    // PDF.js can split a single word across multiple text runs.
    const normalize = (s: string) => s.toLowerCase().replace(/[\s…*#|\x60]/g, "");
    const spans = Array.from(root.querySelectorAll("span")).filter(span => !span.children.length);
    const runs = spans.map(span => normalize(span.textContent ?? ""));
    const needle = normalize(snippet);
    const start = needle ? runs.join("").indexOf(needle) : -1;
    let offset = 0;
    const matches = spans.filter((_, index) => {
      const before = offset;
      offset += runs[index].length;
      return start >= 0 && before < start + needle.length && offset > start;
    });
    for (const span of matches) span.classList.add("pdf-cited");
    const first = matches[0];
    const y = first ? first.getBoundingClientRect().top - root.getBoundingClientRect().top : 0;
    const height = banner.current?.offsetHeight ?? 44;
    setTop(y > height + 16 ? y - height - 8 : first ? y + first.getBoundingClientRect().height + 8 : 8);
    const frame = requestAnimationFrame(() => {
      const stage = root.closest(".pdf-canvas-wrap");
      if (!stage) return;
      const rect = (first ?? banner.current)?.getBoundingClientRect();
      if (!rect) return;
      const bounds = stage.getBoundingClientRect();
      stage.scrollBy({ top: rect.top - bounds.top - bounds.height / 2,
        left: rect.left - bounds.left - bounds.width / 3, behavior: "instant" });
    });
    return () => {
      cancelAnimationFrame(frame);
      for (const span of matches) span.classList.remove("pdf-cited");
    };
  }, [layer, revision, snippet, page]);
  return <div className="review-citation" data-select-exclude="true" style={{ top }} ref={banner} onMouseDown={e => e.stopPropagation()}>
    <strong>Page {page}</strong>
    <span title={snippet}>{snippet || "Cited page"}</span>
    <button aria-label="Dismiss citation" onClick={dismiss}><CloseIcon /></button>
  </div>;
}
