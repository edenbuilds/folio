import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

interface Props {
  streamUrl: string;
}

export function PdfViewer({ streamUrl }: Props) {
  const [pageCount, setPageCount] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [scale, setScale] = useState(1.25);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const docRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const task = pdfjsLib.getDocument({
      url: streamUrl,
      rangeChunkSize: 1024 * 1024,
      disableAutoFetch: true,
    });
    void task.promise
      .then((doc) => {
        if (cancelled) {
          void doc.destroy();
          return;
        }
        docRef.current = doc;
        setPageCount(doc.numPages);
        setPageNum(1);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load PDF document.");
        setLoading(false);
      });
    return () => {
      cancelled = true;
      void task.destroy();
      void docRef.current?.destroy();
      docRef.current = null;
    };
  }, [streamUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === "ArrowLeft" && pageNum > 1) {
        setPageNum((p) => p - 1);
      } else if (e.key === "ArrowRight" && pageNum < pageCount) {
        setPageNum((p) => p + 1);
      } else if ((e.metaKey || e.ctrlKey) && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        setScale((s) => Math.min(3, +(s + 0.25).toFixed(2)));
      } else if ((e.metaKey || e.ctrlKey) && e.key === "-") {
        e.preventDefault();
        setScale((s) => Math.max(0.5, +(s - 0.25).toFixed(2)));
      } else if ((e.metaKey || e.ctrlKey) && e.key === "0") {
        e.preventDefault();
        setScale(1.25);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pageNum, pageCount]);

  useEffect(() => {
    const doc = docRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || pageCount === 0) return;
    let renderTask: pdfjsLib.RenderTask | null = null;
    let cancelled = false;

    void doc
      .getPage(pageNum)
      .then((page) => {
        if (cancelled) return;
        const dpr = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale });
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({ canvas, canvasContext: ctx, viewport });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to render PDF page.");
      });

    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [pageNum, scale, pageCount]);

  return (
    <div className="pdf-shell">
      <div className="pdf-controls">
        <button className="mac-btn" type="button" disabled={pageNum <= 1} onClick={() => setPageNum((p) => p - 1)}>
          Prev
        </button>
        <span className="pdf-status">
          {pageCount ? `${pageNum} / ${pageCount}` : "-"}
        </span>
        <button
          className="mac-btn"
          type="button"
          disabled={pageNum >= pageCount}
          onClick={() => setPageNum((p) => p + 1)}
        >
          Next
        </button>
        <span className="toolbar-spacer" />
        <button className="mac-btn" type="button" onClick={() => setScale((s) => Math.max(0.5, +(s - 0.25).toFixed(2)))}>
          -
        </button>
        <span className="pdf-status">{Math.round(scale * 100)}%</span>
        <button className="mac-btn" type="button" onClick={() => setScale((s) => Math.min(3, +(s + 0.25).toFixed(2)))}>
          +
        </button>
      </div>
      {error && <div className="viewer-inline-error">{error}</div>}
      <div className="pdf-canvas-wrap">
        {loading && !error && <div className="pdf-loading">Loading PDF...</div>}
        <canvas ref={canvasRef} style={{ display: loading || error ? "none" : "block" }} />
      </div>
    </div>
  );
}
