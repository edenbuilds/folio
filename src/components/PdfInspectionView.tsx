import { useEffect, useState } from "react";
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
  save: (markdown: string) => void;
}

export function PdfInspectionView({ path, busy, copy, save }: Props) {
  const [report, setReport] = useState<PdfInspectionReport>();
  const [error, setError] = useState("");
  const [tablesOpen, setTablesOpen] = useState(false);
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
          <span>{Math.round(confidence * 100)}% confidence</span>
        </div>
        <div className="drawer-row">
          <span>{pageCount} {pageCount === 1 ? "page" : "pages"}</span>
          <span>{textPages} text · {scannedPages} scanned</span>
        </div>
        <div className="drawer-row">
          <span>Pages needing OCR</span>
          <strong className="inspection-pages">{pagesNeedingOcr.join(", ") || "None"}</strong>
        </div>
      </div>
      <div className="tool-pill-row" role="group" aria-label="Inspection output">
        <button className={`filter-pill ${!tablesOpen ? "is-active" : ""}`}
          aria-pressed={!tablesOpen} onClick={() => setTablesOpen(false)}>Markdown</button>
        <button className={`filter-pill ${tablesOpen ? "is-active" : ""}`}
          aria-pressed={tablesOpen} onClick={() => setTablesOpen(true)}>Tables ({tables.length})</button>
      </div>
      {!tablesOpen && (markdown ? (
        <>
          <textarea className="tool-textarea is-mono" rows={12} readOnly value={markdown} aria-label="Extracted Markdown" />
          <div className="tool-action-row">
            <button className="mac-btn" onClick={() => void copy(markdown, "Markdown")}>Copy Markdown</button>
            <button className="mac-btn primary" disabled={busy} onClick={() => save(markdown)}>Save as .md</button>
          </div>
        </>
      ) : <p className="tool-intro">No Markdown was extracted. This PDF may need OCR.</p>)}
      {tablesOpen && !tables.length && <p className="tool-intro">No tables found in the extracted Markdown.</p>}
      {tablesOpen && tables.map(({ pageHint, headers, rows }, index) => (
        <section className="drawer-section" key={index}>
          <div className="drawer-row">
            <strong>Table {index + 1}{pageHint && ` · Page ${pageHint}`}</strong>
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
