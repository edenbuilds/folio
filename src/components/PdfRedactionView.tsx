import { useState } from "react";
import { piiCategories } from "../lib/pdfPii";
import { scanPdfPii, redactPdf, type PdfPiiScan } from "../lib/pdfTools";

interface Props {
  busy: boolean;
  load: () => Promise<{ bytes: Uint8Array }>;
  run: (fn: () => Promise<void>) => Promise<void>;
  save: (bytes: Uint8Array) => Promise<void>;
}

export function PdfRedactionView({ busy, load, run, save }: Props) {
  const [terms, setTerms] = useState("");
  const [scan, setScan] = useState<PdfPiiScan>();
  const matches = scan && scan.pages.some(page => page.length);
  return (
    <>
      <label className="drawer-row stacked">
        <span className="drawer-label">Custom terms</span>
        <textarea className="tool-textarea" rows={3} disabled={busy} value={terms}
          placeholder="One term per line, case insensitive"
          onChange={e => { setTerms(e.target.value); setScan(undefined); }} />
      </label>
      <p className="tool-intro">Scans selectable text only. Check images and scanned pages separately.</p>
      <button className={`mac-btn ${scan ? "" : "primary"}`} disabled={busy}
        onClick={() => void run(async () => {
          setScan(undefined);
          setScan(await scanPdfPii((await load()).bytes, terms.split("\n")));
        })}>
        {busy && !scan ? "Scanning..." : scan ? "Scan again" : "Scan for matches"}
      </button>
      {scan && (
        <>
          <div className="inspection-summary" role="status">
            {piiCategories.map(key => (
              <div className="drawer-row" key={key}><span>{key}</span><strong>{scan.counts[key]}</strong></div>
            ))}
          </div>
          {matches ? (
            <>
              <p className="tool-intro">
                All matches will be covered permanently. Nearby words in the same text block may be hidden.
                The new PDF will be image-only. Review it before sharing.
              </p>
              <button className="mac-btn primary" disabled={busy}
                onClick={() => void run(async () => save(await redactPdf(scan)))}>
                {busy ? "Preparing copy..." : "Redact & Save As..."}
              </button>
            </>
          ) : <p className="tool-intro">No matching text found.</p>}
        </>
      )}
    </>
  );
}
