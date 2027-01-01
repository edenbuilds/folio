import { useEffect, useState } from "react";
import { ConfidenceBadge, LayoutBlockChip } from "./ExtendPrimitives";
import { JsonTree } from "./JsonTree";
import { escapeCsvCell } from "../lib/docTools";
import { formatError } from "../lib/format";
import { inspectPdf } from "../lib/ipc";
import type { PdfInspectionReport } from "../types/document";

const labels = {
  TextBased: "Text-Based",
  Scanned: "Scanned",
  ImageBased: "Image-Based",
  Mixed: "Mixed",
};

interface Props {
  path: string;
  busy: boolean;
  copy: (text: string, label: string) => Promise<void>;
  save: (content: string, ext: "md" | "json") => void;
  cite: (page: number, snippet: string) => void;
  initialJson: boolean;
}

export function PdfInspectionView({ path, busy, copy, save, cite, initialJson }: Props) {
  const [report, setReport] = useState<PdfInspectionReport>();
  const [error, setError] = useState("");
  const [tab, setTab] = useState(initialJson ? "JSON" : "Markdown");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void inspectPdf(path).then(
        data => { if (!cancelled) setReport(data); },
        err => { if (!cancelled) setError(formatError(err)); }
      );
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [path, attempt]);

  if (error) return (
    <>
      <div role="alert" className="viewer-inline-error">{error}</div>
      <button className="mac-btn" onClick={() => { setError(""); setAttempt(n => n + 1); }}>
        Retry inspection
      </button>
    </>
  );
  if (!report) return <p role="status" className="tool-intro">Inspecting PDF...</p>;

  const { classification, confidence, pageCount, textPages, scannedPages, pagesNeedingOcr, markdown, tables } = report;
  return (
    <>
      <div className="inspection-summary">
        <div className="drawer-row">
          <strong className="inspection-badge">{labels[classification]}</strong>
          <ConfidenceBadge confidence={confidence} />
        </div>
        <div className="drawer-row">
          <span>{pageCount} {pageCount === 1 ? "page" : "pages"}</span>
          <span>{textPages} text · {scannedPages} scanned</span>
        </div>
        <div className="drawer-row">
          <span>Pages needing OCR</span>
          <strong className="inspection-pages">{pagesNeedingOcr.join(", ") || "None"}</strong>
        </div>
        <div className="tool-pill-row" aria-label="Extracted blocks">
          {(Object.keys(report.blocks) as Array<keyof typeof report.blocks>).map(type =>
            <LayoutBlockChip key={type} type={type} count={report.blocks[type]} />)}
        </div>
        <div className="review-pages" aria-label="Page citations">
          {report.pages.map(({ number, snippet }) =>
            <button key={number} className="filter-pill" title={snippet} onClick={() => cite(number, snippet)}>Page {number}</button>)}
        </div>
      </div>
      <div className="tool-pill-row" role="group" aria-label="Inspection output">
        {["Markdown", "Tables", "JSON"].map(label =>
          <button key={label} className={"filter-pill" + (tab === label ? " is-active" : "")}
            aria-pressed={tab === label} onClick={() => setTab(label)}>
            {label}{label === "Tables" && " (" + tables.length + ")"}
          </button>)}
      </div>
      {tab === "JSON" && <>
        <div className="inspection-json"><JsonTree value={report} copy={copy} /></div>
        <div className="tool-action-row">
          <button className="mac-btn" onClick={() => void copy(JSON.stringify(report, null, 2), "JSON")}>Copy JSON</button>
          <button className="mac-btn primary" disabled={busy} onClick={() => save(JSON.stringify(report, null, 2), "json")}>Save as .json</button>
        </div>
      </>}
      {tab === "Markdown" && (markdown ? (
        <>
          <textarea className="tool-textarea is-mono" rows={12} readOnly value={markdown} aria-label="Extracted Markdown" />
          <div className="tool-action-row">
            <button className="mac-btn" onClick={() => void copy(markdown, "Markdown")}>Copy Markdown</button>
            <button className="mac-btn primary" disabled={busy} onClick={() => save(markdown, "md")}>Save as .md</button>
          </div>
        </>
      ) : <p className="tool-intro">No Markdown was extracted. This PDF may need OCR.</p>)}
      {tab === "Tables" && !tables.length && <p className="tool-intro">No tables found in the extracted Markdown.</p>}
      {tab === "Tables" && tables.map(({ pageHint, headers, rows }, index) => (
        <section className="drawer-section" key={index}>
          <div className="drawer-row">
            <strong>Table {index + 1} {pageHint && <button className="filter-pill" onClick={() => cite(pageHint, headers.join(" "))}>Page {pageHint}</button>}</strong>
            <button className="mac-btn tool-btn-sm" onClick={() => {
              const csv = [headers, ...rows].map(row => row.map(cell => escapeCsvCell(cell, ",")).join(",")).join("\r\n");
              void copy(csv, "CSV");
            }}>Copy CSV</button>
          </div>
          <div className="inspection-table" tabIndex={0} role="region" aria-label={`Table ${index + 1}`}>
            <table>
              <thead><tr>{headers.map((cell, i) => <th key={i} scope="col">{cell}</th>)}</tr></thead>
              <tbody>{rows.map((row, i) => (
                <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        </section>
      ))}
      <span className="tool-intro">Inspected locally in {report.elapsedMs} ms</span>
    </>
  );
}
