import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MoreHorizontalIcon,
} from "../components/Icons";
import { CitationHighlightOverlay } from "../components/ExtendPrimitives";
import { PinCluster } from "../components/FolioMotionKit";
import {
  addAnnotation as appendAnnotation,
  burnPdfAnnotations,
  createAnnotationHistory,
  createAnnotationId,
  pushAnnotationHistory,
  redoAnnotationHistory,
  removeAnnotation as filterOutAnnotation,
  undoAnnotationHistory,
  type AnnotationPoint,
  type FolioAnnotation,
} from "../lib/annotations";
import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { base64ToUint8, formatError, uint8ToBase64 } from "../lib/format";
import { readPageText } from "../lib/pdfText";
import { readPdfBytes, savePdfBytes } from "../lib/ipc";
import type {
  PdfViewerHandle,
  SearchMatchState,
} from "../types/document";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

type PdfTool =
  | "select"
  | "highlight"
  | "underline"
  | "strike"
  | "note"
  | "text"
  | "rect"
  | "arrow"
  | "ink";

interface PdfFormFieldItem {
  name: string;
  kind: "text" | "checkbox" | "dropdown" | "radio";
  value: string | boolean;
  options?: string[];
}

interface SearchHit {
  pageNum: number;
  offset: number;
}

interface DragRect {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

interface Props {
  docId: string;
  streamUrl: string;
  editMode: boolean;
  isActive?: boolean;
  searchQuery: string;
  responsiveWidth?: number | null;
  onDirtyChange: (dirty: boolean) => void;
  onMatchStateChange?: (state: SearchMatchState) => void;
  onMetaChange?: (meta: { pageNum: number; pageCount: number; scale: number }) => void;
  onAnnotationsChange?: (annotations: FolioAnnotation[]) => void;
  onOpenESign?: () => void;
}

interface ThumbnailProps {
  doc: pdfjsLib.PDFDocumentProxy | null;
  pageNum: number;
  active: boolean;
  dropIndicator?: "above" | "below" | null;
  onClick: () => void;
  onDragStart?: (e: React.DragEvent<HTMLButtonElement>) => void;
  onDragOver?: (e: React.DragEvent<HTMLButtonElement>) => void;
  onDrop?: (e: React.DragEvent<HTMLButtonElement>) => void;
  onDragEnd?: () => void;
  revision: number;
}

function PdfThumbnail({
  doc,
  pageNum,
  active,
  dropIndicator,
  onClick,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  revision,
}: ThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!doc || !canvas || pageNum > doc.numPages) return;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;
    void doc
      .getPage(pageNum)
      .then((page) => {
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const thumbScale = 112 / baseViewport.width;
        const viewport = page.getViewport({ scale: thumbScale });
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.round(viewport.width)}px`;
        canvas.style.height = `${Math.round(viewport.height)}px`;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        renderTask = page.render({ canvas, canvasContext: ctx, viewport, transform: [dpr, 0, 0, dpr, 0, 0] });
        return renderTask.promise;
      })
      .catch(() => {
        // Ignore cancelled thumbnail render.
      });
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [doc, pageNum, revision]);

  return (
    <button
      type="button"
      draggable
      className={`pdf-thumb-item ${active ? "active" : ""} ${dropIndicator === "above" ? "drop-above" : ""} ${dropIndicator === "below" ? "drop-below" : ""}`}
      onClick={onClick}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      <canvas ref={canvasRef} className="pdf-thumb-canvas" />
      <span className="pdf-thumb-label" data-select-exclude="true">{pageNum}</span>
    </button>
  );
}

const MAX_UNDO_SNAPSHOTS = 15;

export const PdfViewer = forwardRef<PdfViewerHandle, Props>(function PdfViewer(
  {
    docId,
    streamUrl,
    editMode,
    isActive = true,
    searchQuery,
    responsiveWidth = null,
    onDirtyChange,
    onMatchStateChange,
    onMetaChange,
    onAnnotationsChange,
    onOpenESign,
  },
  ref
) {
  const [citation, setCitation] = useState<{ page: number; snippet: string }>();
  const [pageCount, setPageCount] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [scale, setScale] = useState(1.25);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [thumbsOpen, setThumbsOpen] = useState(false);
  const [annotateOpen, setAnnotateOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [formsOpen, setFormsOpen] = useState(false);
  const [tool, setTool] = useState<PdfTool>("select");
  const [noteText, setNoteText] = useState("Note");
  const [noteColor, setNoteColor] = useState("#17161B");
  const [highlightColor, setHighlightColor] = useState("#D2FC59");
  const [dragRect, setDragRect] = useState<DragRect | null>(null);
  const [inkDraft, setInkDraft] = useState<AnnotationPoint[] | null>(null);
  const [annHistory, setAnnHistory] = useState(() => createAnnotationHistory([]));
  const [revision, setRevision] = useState(0);
  const [renderedPage, setRenderedPage] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [undoStack, setUndoStack] = useState<Uint8Array[]>([]);
  const [redoStack, setRedoStack] = useState<Uint8Array[]>([]);
  const [formFields, setFormFields] = useState<PdfFormFieldItem[]>([]);
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [textRevision, setTextRevision] = useState(0);
  const [activeHitIdx, setActiveHitIdx] = useState(0);
  const [thumbDrag, setThumbDrag] = useState<{
    fromPage: number;
    overPage: number;
    side: "above" | "below";
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const pageContainerRef = useRef<HTMLDivElement>(null);
  const mergeInputRef = useRef<HTMLInputElement>(null);
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);
  const docRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const currentBytesRef = useRef<Uint8Array | null>(null);
  const pageTextsRef = useRef<string[]>([]);
  const pendingScrollRatioRef = useRef<{ x: number; y: number } | null>(null);

  const updateScale = useCallback((next: number | ((prev: number) => number)) => {
    const el = stageRef.current;
    if (el) {
      const maxX = Math.max(1, el.scrollWidth - el.clientWidth);
      const maxY = Math.max(1, el.scrollHeight - el.clientHeight);
      pendingScrollRatioRef.current = {
        x: el.scrollWidth > el.clientWidth ? el.scrollLeft / maxX : 0.5,
        y: el.scrollHeight > el.clientHeight ? el.scrollTop / maxY : 0,
      };
    }
    setScale(next);
  }, []);

  const scrollStagePage = useCallback(
    (direction: 1 | -1) => {
      const el = stageRef.current;
      if (!el) return;
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      if (direction === 1) {
        if (el.scrollTop < maxScroll - 8) {
          el.scrollBy({ top: Math.max(240, el.clientHeight * 0.85), behavior: "smooth" });
        } else if (pageNum < pageCount) {
          setPageNum((p) => p + 1);
          el.scrollTo({ top: 0, behavior: "smooth" });
        }
      } else {
        if (el.scrollTop > 8) {
          el.scrollBy({ top: -Math.max(240, el.clientHeight * 0.85), behavior: "smooth" });
        } else if (pageNum > 1) {
          setPageNum((p) => p - 1);
          el.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
    },
    [pageNum, pageCount]
  );

  const markDirty = useCallback(
    (next: boolean) => {
      setDirty(next);
      onDirtyChange(next);
    },
    [onDirtyChange]
  );

  const annotations = annHistory.present;
  const annotationsRef = useRef<FolioAnnotation[]>(annotations);
  annotationsRef.current = annotations;
  const onAnnotationsChangeRef = useRef(onAnnotationsChange);
  onAnnotationsChangeRef.current = onAnnotationsChange;

  useEffect(() => {
    onAnnotationsChangeRef.current?.(annotations);
  }, [annotations]);

  const commitAnnotation = useCallback(
    (ann: FolioAnnotation) => {
      setAnnHistory((prev) => pushAnnotationHistory(prev, appendAnnotation(prev.present, ann)));
      markDirty(true);
    },
    [markDirty]
  );

  const removeAnnotationById = useCallback(
    (id: string) => {
      setAnnHistory((prev) => pushAnnotationHistory(prev, filterOutAnnotation(prev.present, id)));
      markDirty(true);
    },
    [markDirty]
  );

  const handleAnnotateUndo = useCallback(() => {
    setAnnHistory((prev) => undoAnnotationHistory(prev));
  }, []);

  const handleAnnotateRedo = useCallback(() => {
    setAnnHistory((prev) => redoAnnotationHistory(prev));
  }, []);

  const isAnnotateActive = editMode || annotateOpen;

  useEffect(() => {
    onMetaChange?.({ pageNum, pageCount, scale });
  }, [pageNum, pageCount, scale, onMetaChange]);

  const loadPdfFromSource = useCallback(
    async (
      source: { url: string } | { data: Uint8Array },
      keepPage?: number,
      opts?: { suppressError?: boolean }
    ): Promise<boolean> => {
      setLoading(true);
      setError(null);
      const prevDoc = docRef.current;
      const task =
        "data" in source
          ? pdfjsLib.getDocument({ data: source.data.slice() })
          : pdfjsLib.getDocument({
              url: source.url,
              rangeChunkSize: 1024 * 1024,
              disableAutoFetch: true,
            });
      void loadingTaskRef.current?.destroy();
      loadingTaskRef.current = task;
      try {
        const nextDoc = await task.promise;
        if (loadingTaskRef.current !== task) return false;
        loadingTaskRef.current = null;
        if (prevDoc) {
          void prevDoc.destroy();
        }
        docRef.current = nextDoc;
        pageTextsRef.current = [];
        setPageCount(nextDoc.numPages);
        const targetPage = keepPage ? Math.min(Math.max(1, keepPage), nextDoc.numPages) : 1;
        setPageNum(targetPage);
        setPageInput(String(targetPage));
        setRevision((r) => r + 1);
        setLoading(false);
        return true;
      } catch (err) {
        if (loadingTaskRef.current !== task) return false;
        loadingTaskRef.current = null;
        if (!opts?.suppressError) {
          setError(formatError(err));
          setLoading(false);
        }
        return false;
      }
    },
    []
  );

  // Load initial document stream, falling back to IPC bytes if stream loading fails.
  useEffect(() => {
    let cancelled = false;
    currentBytesRef.current = null;
    setUndoStack([]);
    setRedoStack([]);
    setFormFields([]);
    setFormsOpen(false);
    markDirty(false);
    void (async () => {
      const ok = await loadPdfFromSource({ url: streamUrl }, undefined, { suppressError: true });
      if (ok || cancelled) return;
      try {
        const b64 = await readPdfBytes(docId);
        if (cancelled) return;
        const bytes = base64ToUint8(b64);
        currentBytesRef.current = bytes;
        await loadPdfFromSource({ data: bytes });
      } catch (err) {
        if (cancelled) return;
        setError(formatError(err));
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      void loadingTaskRef.current?.destroy();
      loadingTaskRef.current = null;
      void docRef.current?.destroy();
      docRef.current = null;
    };
  }, [docId, streamUrl, loadPdfFromSource, markDirty]);

  useEffect(() => { setCitation(c => c?.page === pageNum ? c : undefined); }, [pageNum]);

  // Keep page input synchronized with pageNum.
  useEffect(() => {
    setPageInput(String(pageNum));
  }, [pageNum]);

  const ensureBytesLoaded = useCallback(async (): Promise<Uint8Array> => {
    if (currentBytesRef.current) return currentBytesRef.current;
    const b64 = await readPdfBytes(docId);
    const bytes = base64ToUint8(b64);
    currentBytesRef.current = bytes;
    return bytes;
  }, [docId]);

  const inspectFormFields = useCallback(async (bytes: Uint8Array) => {
    try {
      const pdfLib = await import("pdf-lib");
      const pdfDoc = await pdfLib.PDFDocument.load(bytes, { ignoreEncryption: true });
      const form = pdfDoc.getForm();
      const fields = form.getFields();
      const items: PdfFormFieldItem[] = [];
      for (const field of fields) {
        const name = field.getName();
        if (field instanceof pdfLib.PDFTextField) {
          items.push({ name, kind: "text", value: field.getText() ?? "" });
        } else if (field instanceof pdfLib.PDFCheckBox) {
          items.push({ name, kind: "checkbox", value: field.isChecked() });
        } else if (field instanceof pdfLib.PDFDropdown) {
          items.push({
            name,
            kind: "dropdown",
            value: field.getSelected()[0] ?? "",
            options: field.getOptions(),
          });
        } else if (field instanceof pdfLib.PDFRadioGroup) {
          items.push({
            name,
            kind: "radio",
            value: field.getSelected() ?? "",
            options: field.getOptions(),
          });
        }
      }
      setFormFields(items);
      if (items.length > 0) setFormsOpen(true);
    } catch {
      setFormFields([]);
    }
  }, []);

  // Lazily load bytes and detect AcroForm fields when entering Edit Mode.
  useEffect(() => {
    if (!editMode) {
      if (!annotateOpen) setTool("select");
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const bytes = await ensureBytesLoaded();
        if (!cancelled) {
          await inspectFormFields(bytes);
        }
      } catch (err) {
        if (!cancelled) setError(formatError(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [editMode, annotateOpen, ensureBytesLoaded, inspectFormFields]);

  const applyPdfMutation = useCallback(
    async (
      mutator: (pdfLib: typeof import("pdf-lib"), doc: import("pdf-lib").PDFDocument) => Promise<void> | void,
      nextPageOverride?: number
    ) => {
      setBusy(true);
      setError(null);
      try {
        const before = await ensureBytesLoaded();
        const pdfLib = await import("pdf-lib");
        const pdfDoc = await pdfLib.PDFDocument.load(before, { ignoreEncryption: true });
        await mutator(pdfLib, pdfDoc);
        const after = new Uint8Array(await pdfDoc.save());
        setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_SNAPSHOTS - 1)), before.slice()]);
        setRedoStack([]);
        currentBytesRef.current = after;
        markDirty(true);
        await loadPdfFromSource({ data: after }, nextPageOverride ?? pageNum);
        await inspectFormFields(after);
      } catch (err) {
        setError(formatError(err));
      } finally {
        setBusy(false);
      }
    },
    [ensureBytesLoaded, inspectFormFields, loadPdfFromSource, markDirty, pageNum]
  );

  const handleUndo = useCallback(async () => {
    if (undoStack.length === 0 || !currentBytesRef.current) return;
    const prevBytes = undoStack[undoStack.length - 1];
    const current = currentBytesRef.current;
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s.slice(-(MAX_UNDO_SNAPSHOTS - 1)), current.slice()]);
    currentBytesRef.current = prevBytes;
    markDirty(undoStack.length > 1);
    await loadPdfFromSource({ data: prevBytes }, pageNum);
    await inspectFormFields(prevBytes);
  }, [undoStack, markDirty, loadPdfFromSource, pageNum, inspectFormFields]);

  const handleRedo = useCallback(async () => {
    if (redoStack.length === 0 || !currentBytesRef.current) return;
    const nextBytes = redoStack[redoStack.length - 1];
    const current = currentBytesRef.current;
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s.slice(-(MAX_UNDO_SNAPSHOTS - 1)), current.slice()]);
    currentBytesRef.current = nextBytes;
    markDirty(true);
    await loadPdfFromSource({ data: nextBytes }, pageNum);
    await inspectFormFields(nextBytes);
  }, [redoStack, markDirty, loadPdfFromSource, pageNum, inspectFormFields]);

  const rotateCurrentPage = async (deltaDeg: number) => {
    await applyPdfMutation((pdfLib, pdfDoc) => {
      const page = pdfDoc.getPage(pageNum - 1);
      const cur = page.getRotation().angle;
      page.setRotation(pdfLib.degrees((cur + deltaDeg + 360) % 360));
    });
  };

  const deleteCurrentPage = async () => {
    if (pageCount <= 1) {
      setError("Cannot delete the only remaining page.");
      return;
    }
    const target = Math.max(1, pageNum - 1);
    await applyPdfMutation((_pdfLib, pdfDoc) => {
      pdfDoc.removePage(pageNum - 1);
    }, target);
  };

  const reorderPage = useCallback(
    async (fromPage1Based: number, toPage1Based: number) => {
      if (
        fromPage1Based === toPage1Based ||
        fromPage1Based < 1 ||
        toPage1Based < 1 ||
        fromPage1Based > pageCount ||
        toPage1Based > pageCount
      ) {
        return;
      }
      const fromIdx = fromPage1Based - 1;
      const toIdx = toPage1Based - 1;
      await applyPdfMutation(async (_pdfLib, pdfDoc) => {
        const [copied] = await pdfDoc.copyPages(pdfDoc, [fromIdx]);
        pdfDoc.removePage(fromIdx);
        pdfDoc.insertPage(toIdx, copied);
      }, toPage1Based);
    },
    [applyPdfMutation, pageCount]
  );

  const moveCurrentPage = async (direction: -1 | 1) => {
    const targetIdx = pageNum - 1 + direction;
    if (targetIdx < 0 || targetIdx >= pageCount) return;
    await reorderPage(pageNum, targetIdx + 1);
  };

  const handleMergePdf = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const otherBytes = new Uint8Array(await file.arrayBuffer());
    await applyPdfMutation(async (pdfLib, pdfDoc) => {
      const otherDoc = await pdfLib.PDFDocument.load(otherBytes, { ignoreEncryption: true });
      const indices = otherDoc.getPageIndices();
      const copied = await pdfDoc.copyPages(otherDoc, indices);
      for (const p of copied) pdfDoc.addPage(p);
    });
  };

  const handleFormFieldCommit = async (item: PdfFormFieldItem, nextValue: string | boolean) => {
    setFormFields((prev) =>
      prev.map((f) => (f.name === item.name ? { ...f, value: nextValue } : f))
    );
    await applyPdfMutation((pdfLib, pdfDoc) => {
      const form = pdfDoc.getForm();
      if (item.kind === "text") {
        const field = form.getField(item.name);
        if (field instanceof pdfLib.PDFTextField) {
          field.setText(String(nextValue));
        }
      } else if (item.kind === "checkbox") {
        const field = form.getField(item.name);
        if (field instanceof pdfLib.PDFCheckBox) {
          if (nextValue) field.check();
          else field.uncheck();
        }
      } else if (item.kind === "dropdown") {
        const field = form.getField(item.name);
        if (field instanceof pdfLib.PDFDropdown && typeof nextValue === "string" && nextValue) {
          field.select(nextValue);
        }
      } else if (item.kind === "radio") {
        const field = form.getField(item.name);
        if (field instanceof pdfLib.PDFRadioGroup && typeof nextValue === "string" && nextValue) {
          field.select(nextValue);
        }
      }
    });
  };

  const fitWidth = useCallback(async () => {
    const doc = docRef.current;
    const stage = stageRef.current;
    if (!doc || !stage || pageCount === 0) return;
    const page = await doc.getPage(pageNum);
    const vp = page.getViewport({ scale: 1 });
    const avail = Math.max(180, stage.clientWidth - 48);
    const nextScale = Math.min(3, Math.max(0.25, +(avail / vp.width).toFixed(2)));
    updateScale(nextScale);
  }, [pageNum, pageCount, updateScale]);

  // Refit PDF width automatically when responsive preview width changes.
  useEffect(() => {
    if (responsiveWidth === null || pageCount === 0) return;
    const raf = requestAnimationFrame(() => {
      void fitWidth();
    });
    return () => cancelAnimationFrame(raf);
  }, [responsiveWidth, pageCount, fitWidth]);

  useEffect(() => {
    if (responsiveWidth === null || pageCount === 0) return;
    const stage = stageRef.current;
    if (!stage || typeof ResizeObserver === "undefined") return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        void fitWidth();
      });
    });
    ro.observe(stage);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [responsiveWidth, pageCount, fitWidth]);

  // Render active page HiDPI canvas + real selectable text layer.
  useEffect(() => {
    const doc = docRef.current;
    const canvas = canvasRef.current;
    const textLayerEl = textLayerRef.current;
    if (!doc || !canvas || !textLayerEl || pageCount === 0) return;
    let renderTask: pdfjsLib.RenderTask | null = null;
    let textLayerInstance: pdfjsLib.TextLayer | null = null;
    let cancelled = false;

    void doc
      .getPage(pageNum)
      .then(async (page) => {
        if (cancelled) return;
        const dpr = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale });
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        if (pendingScrollRatioRef.current) {
          const anchor = pendingScrollRatioRef.current;
          pendingScrollRatioRef.current = null;
          requestAnimationFrame(() => {
            const el = stageRef.current;
            if (!el) return;
            const maxX = Math.max(0, el.scrollWidth - el.clientWidth);
            const maxY = Math.max(0, el.scrollHeight - el.clientHeight);
            el.scrollLeft = anchor.x * maxX;
            el.scrollTop = anchor.y * maxY;
          });
        }
        textLayerEl.replaceChildren();
        textLayerEl.style.setProperty("--total-scale-factor", String(viewport.scale * viewport.userUnit));

        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        renderTask = page.render({ canvas, canvasContext: ctx, viewport, transform: [dpr, 0, 0, dpr, 0, 0] });
        await renderTask.promise;
        if (cancelled) return;
        setRenderedPage(pageNum);

        try {
          textLayerInstance = new pdfjsLib.TextLayer({
            textContentSource: page.streamTextContent(),
            container: textLayerEl,
            viewport,
          });
          await textLayerInstance.render();
          if (!cancelled) setTextRevision((n) => n + 1);
        } catch (err) {
          // Selection is optional. Keep the completed canvas visible.
          if (!cancelled) {
            textLayerEl.replaceChildren();
            console.warn("PDF text layer unavailable", err);
          }
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof Error && err.name === "RenderingCancelledException") return;
        setError(formatError(err));
      });

    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayerInstance?.cancel();
    };
  }, [pageNum, scale, pageCount, revision]);

  const readPageTexts = useCallback(async (signal: AbortSignal) => {
    if (loadingTaskRef.current) await loadingTaskRef.current.promise;
    const doc = docRef.current;
    if (!doc) throw new Error("PDF unavailable");
    if (pageTextsRef.current.length !== doc.numPages) {
      const texts: string[] = [];
      for (let p = 1; p <= doc.numPages; p++) {
        signal.throwIfAborted();
        const page = await doc.getPage(p);
        texts.push(await readPageText(page.streamTextContent()));
      }
      signal.throwIfAborted();
      if (docRef.current !== doc) throw new Error("PDF changed");
      pageTextsRef.current = texts;
    }
    return pageTextsRef.current;
  }, []);

  // Full-text search across all pages.
  useEffect(() => {
    const doc = docRef.current;
    const q = searchQuery.trim().toLowerCase();
    if (!doc || !q || pageCount === 0) {
      setSearchHits([]);
      setActiveHitIdx(0);
      onMatchStateChange?.({ currentMatch: 0, totalMatches: 0 });
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    void readPageTexts(signal).then((texts) => {
      if (signal.aborted) return;
      const hits: SearchHit[] = [];
      texts.forEach((txt, idx) => {
        const lower = txt.toLowerCase();
        let pos = 0;
        while ((pos = lower.indexOf(q, pos)) !== -1) {
          hits.push({ pageNum: idx + 1, offset: pos });
          pos += q.length;
        }
      });
      setSearchHits(hits);
      setActiveHitIdx(0);
      if (hits.length > 0) {
        setPageNum(hits[0].pageNum);
        onMatchStateChange?.({ currentMatch: 1, totalMatches: hits.length });
      } else {
        onMatchStateChange?.({ currentMatch: 0, totalMatches: 0 });
      }
    }).catch((err) => {
      if (signal.aborted) return;
      setSearchHits([]);
      onMatchStateChange?.({ currentMatch: 0, totalMatches: 0 });
      console.warn("PDF search unavailable", err);
    });

    return () => {
      controller.abort();
    };
  }, [searchQuery, pageCount, revision, onMatchStateChange, readPageTexts]);

  const jumpHit = useCallback(
    (delta: number) => {
      if (searchHits.length === 0) return;
      const nextIdx = (activeHitIdx + delta + searchHits.length) % searchHits.length;
      setActiveHitIdx(nextIdx);
      setPageNum(searchHits[nextIdx].pageNum);
      onMatchStateChange?.({ currentMatch: nextIdx + 1, totalMatches: searchHits.length });
    },
    [searchHits, activeHitIdx, onMatchStateChange]
  );

  // Highlight matching spans in the active page's text layer.
  useEffect(() => {
    const el = textLayerRef.current;
    if (!el) return;
    const q = searchQuery.trim().toLowerCase();
    const hits = searchHits.filter((hit) => hit.pageNum === pageNum);
    const active = searchHits[activeHitIdx];
    let offset = 0;
    let index = 0;
    el.querySelectorAll("span").forEach((span) => {
      const end = offset + (span.textContent ?? "").toLowerCase().length;
      while (index < hits.length && hits[index].offset + q.length <= offset) index++;
      const matched = Boolean(q && index < hits.length && hits[index].offset < end);
      const selected = matched && active?.pageNum === pageNum &&
        active.offset < end && active.offset + q.length > offset;
      span.classList.toggle("pdf-match", matched);
      span.classList.toggle("pdf-match-active", selected);
      if (selected && active.offset >= offset) span.scrollIntoView({ block: "center", inline: "nearest" });
      offset = end + 1;
    });
  }, [searchQuery, pageNum, textRevision, searchHits, activeHitIdx]);

  // Keyboard navigation (zoom/find/Quick Look Space are coordinated by App.tsx).
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (editMode && mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) void handleRedo();
        else void handleUndo();
        return;
      }
      if (mod || e.altKey) return;
      if (e.key === "ArrowLeft") {
        if (pageNum > 1) {
          e.preventDefault();
          setPageNum((p) => p - 1);
        }
      } else if (e.key === "ArrowRight") {
        if (pageNum < pageCount) {
          e.preventDefault();
          setPageNum((p) => p + 1);
        }
      } else if (e.key === "PageDown") {
        e.preventDefault();
        scrollStagePage(1);
      } else if (e.key === "PageUp") {
        e.preventDefault();
        scrollStagePage(-1);
      } else if (e.key === "Home") {
        e.preventDefault();
        setPageNum(1);
        stageRef.current?.scrollTo({ top: 0 });
      } else if (e.key === "End") {
        if (pageCount > 0) {
          e.preventDefault();
          setPageNum(pageCount);
        }
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        stageRef.current?.scrollBy({ top: 80, behavior: "smooth" });
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        stageRef.current?.scrollBy({ top: -80, behavior: "smooth" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isActive, pageNum, pageCount, editMode, handleUndo, handleRedo, scrollStagePage]);

  const activeInkColor =
    tool === "highlight" || tool === "note" ? highlightColor : noteColor;

  const handleOverlayMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!isAnnotateActive || tool === "select") return;
    const rect = pageContainerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const x = Math.min(Math.max(0, e.clientX - rect.left), rect.width);
    const y = Math.min(Math.max(0, e.clientY - rect.top), rect.height);
    const xRatio = x / rect.width;
    const yRatio = y / rect.height;

    if (tool === "text") {
      const label = noteText.trim() || "Note";
      commitAnnotation({
        id: createAnnotationId("ft"),
        type: "freetext",
        page: pageNum,
        color: noteColor,
        rect: { x: xRatio, y: yRatio, width: 0.24, height: 0.04 },
        text: label,
        createdAt: new Date().toISOString(),
      });
      return;
    }

    if (tool === "note") {
      const body = noteText.trim() || "Note";
      commitAnnotation({
        id: createAnnotationId("note"),
        type: "note",
        page: pageNum,
        color: highlightColor,
        rect: { x: xRatio, y: yRatio, width: 0.032, height: 0.032 },
        comment: body,
        createdAt: new Date().toISOString(),
      });
      return;
    }

    if (tool === "ink") {
      setInkDraft([{ x: xRatio, y: yRatio }]);
      return;
    }

    setDragRect({ startX: x, startY: y, endX: x, endY: y });
  };

  const handleOverlayMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!isAnnotateActive || tool === "select") return;
    const rect = pageContainerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const x = Math.min(Math.max(0, e.clientX - rect.left), rect.width);
    const y = Math.min(Math.max(0, e.clientY - rect.top), rect.height);

    if (tool === "ink" && inkDraft) {
      const nx = x / rect.width;
      const ny = y / rect.height;
      const prev = inkDraft[inkDraft.length - 1];
      if (!prev || Math.hypot(nx - prev.x, ny - prev.y) > 0.004) {
        setInkDraft((curr) => (curr ? [...curr, { x: nx, y: ny }] : curr));
      }
      return;
    }

    if (dragRect) {
      setDragRect({
        ...dragRect,
        endX: x,
        endY: y,
      });
    }
  };

  const handleOverlayMouseUp = () => {
    const rect = pageContainerRef.current?.getBoundingClientRect();
    if (tool === "ink" && inkDraft) {
      const pts = inkDraft;
      setInkDraft(null);
      if (pts.length >= 2) {
        const minX = Math.min(...pts.map((p) => p.x));
        const maxX = Math.max(...pts.map((p) => p.x));
        const minY = Math.min(...pts.map((p) => p.y));
        const maxY = Math.max(...pts.map((p) => p.y));
        commitAnnotation({
          id: createAnnotationId("ink"),
          type: "ink",
          page: pageNum,
          color: noteColor,
          rect: {
            x: minX,
            y: minY,
            width: Math.max(0.01, maxX - minX),
            height: Math.max(0.01, maxY - minY),
          },
          points: pts,
          createdAt: new Date().toISOString(),
        });
      }
      return;
    }

    if (!dragRect || !rect || rect.width <= 0 || rect.height <= 0) {
      setDragRect(null);
      return;
    }

    const captured = dragRect;
    setDragRect(null);

    if (tool === "arrow") {
      const x1 = captured.startX / rect.width;
      const y1 = captured.startY / rect.height;
      const x2 = captured.endX / rect.width;
      const y2 = captured.endY / rect.height;
      commitAnnotation({
        id: createAnnotationId("arr"),
        type: "shape",
        shapeKind: "arrow",
        page: pageNum,
        color: noteColor,
        rect: { x: x1, y: y1, width: x2 - x1, height: y2 - y1 },
        createdAt: new Date().toISOString(),
      });
      return;
    }

    const minX = Math.min(captured.startX, captured.endX);
    const minY = Math.min(captured.startY, captured.endY);
    const rawW = Math.abs(captured.endX - captured.startX);
    const rawH = Math.abs(captured.endY - captured.startY);
    const w = rawW < 8 ? 140 : rawW;
    const h = rawH < 8 ? (tool === "rect" ? 60 : 20) : rawH;
    const nRect = {
      x: minX / rect.width,
      y: minY / rect.height,
      width: w / rect.width,
      height: h / rect.height,
    };

    if (tool === "rect") {
      commitAnnotation({
        id: createAnnotationId("rect"),
        type: "shape",
        shapeKind: "rect",
        page: pageNum,
        color: noteColor,
        rect: nRect,
        createdAt: new Date().toISOString(),
      });
      return;
    }

    if (tool === "highlight" || tool === "underline" || tool === "strike") {
      commitAnnotation({
        id: createAnnotationId(tool.slice(0, 2)),
        type: tool,
        page: pageNum,
        color: tool === "highlight" ? highlightColor : noteColor,
        rect: nRect,
        createdAt: new Date().toISOString(),
      });
    }
  };

  useImperativeHandle(
    ref,
    () => ({
      save: async (saveAsPath?: string) => {
        const baseBytes = await ensureBytesLoaded();
        const pendingAnns = annotationsRef.current;
        const outputBytes =
          pendingAnns.length > 0
            ? await burnPdfAnnotations(baseBytes, pendingAnns)
            : baseBytes;
        const res = await savePdfBytes({
          docId,
          bytesBase64: uint8ToBase64(outputBytes),
          saveAsPath,
        });
        if (pendingAnns.length > 0) {
          currentBytesRef.current = outputBytes;
          setAnnHistory(createAnnotationHistory([]));
          await loadPdfFromSource({ data: outputBytes }, pageNum);
        }
        markDirty(false);
        return res;
      },
      nextMatch: () => jumpHit(1),
      prevMatch: () => jumpHit(-1),
      readPageTexts,
      cite: (page, snippet) => {
        setPageNum(page);
        setCitation({ page, snippet });
      },
      jumpToPage: (target: number) => {
        if (pageCount <= 0) return;
        const clamped = Math.min(pageCount, Math.max(1, target));
        setPageNum(clamped);
        setPageInput(String(clamped));
      },
      reorderPage,
      getPageCount: () => pageCount,
      getPageNum: () => pageNum,
      getBytes: async () => {
        const base = await ensureBytesLoaded();
        const pendingAnns = annotationsRef.current;
        return pendingAnns.length > 0 ? burnPdfAnnotations(base, pendingAnns) : base;
      },
      addAnnotation: commitAnnotation,
      removeAnnotation: removeAnnotationById,
      zoomIn: () => updateScale((s) => Math.min(3, +(s + 0.25).toFixed(2))),
      zoomOut: () => updateScale((s) => Math.max(0.5, +(s - 0.25).toFixed(2))),
      resetZoom: () => updateScale(1),
      toggleThumbs: () => setThumbsOpen((v) => !v),
      scrollPage: scrollStagePage,
    }),
    [
      docId,
      readPageTexts,
      ensureBytesLoaded,
      loadPdfFromSource,
      pageNum,
      markDirty,
      jumpHit,
      pageCount,
      reorderPage,
      commitAnnotation,
      removeAnnotationById,
      updateScale,
      scrollStagePage,
    ]
  );

  const commitPageJump = () => {
    const parsed = parseInt(pageInput, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= pageCount) {
      setPageNum(parsed);
    } else {
      setPageInput(String(pageNum));
    }
  };

  return (
    <div className="pdf-shell">
      <div className="editor-toolbar">
        <div className="toolbar-compact-group" role="group" aria-label="Page navigation">
          <button
            className="mac-btn pill-tool"
            type="button"
            disabled={pageNum <= 1}
            onClick={() => setPageNum((p) => p - 1)}
            aria-label="Previous page"
            title="Previous page (Left arrow)"
          >
            <ChevronLeftIcon />
          </button>
          <input
            className="pdf-page-input"
            type="text"
            inputMode="numeric"
            aria-label="Page number"
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            onBlur={commitPageJump}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitPageJump();
            }}
          />
          <span className="pdf-status" data-select-exclude="true">/ {pageCount || "-"}</span>
          <button
            className="mac-btn pill-tool"
            type="button"
            disabled={pageNum >= pageCount}
            onClick={() => setPageNum((p) => p + 1)}
            aria-label="Next page"
            title="Next page (Right arrow)"
          >
            <ChevronRightIcon />
          </button>
        </div>

        <span className="toolbar-spacer" />

        <div className="toolbar-compact-group" role="group" aria-label="Zoom controls">
          <button
            className="mac-btn pill-tool"
            type="button"
            onClick={() => updateScale((s) => Math.max(0.5, +(s - 0.25).toFixed(2)))}
            aria-label="Zoom out"
            title="Zoom out (Cmd+-)"
          >
            -
          </button>
          <button
            className="mac-btn pill-tool"
            type="button"
            onClick={() => void fitWidth()}
            aria-label={`Zoom ${Math.round(scale * 100)}%, click to fit width`}
            title="Fit width"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            className="mac-btn pill-tool"
            type="button"
            onClick={() => updateScale((s) => Math.min(3, +(s + 0.25).toFixed(2)))}
            aria-label="Zoom in"
            title="Zoom in (Cmd+=)"
          >
            +
          </button>
        </div>

        {busy && <span className="status-pill">Updating...</span>}
        {dirty && <span className="status-pill">Edited</span>}

        <div className="viewer-more-wrap">
          <button
            className={`mac-btn pill-tool ${moreOpen ? "active" : ""}`}
            type="button"
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            aria-label="More PDF actions"
            title="More PDF actions (Pages, Annotate, Rotate, Sign)"
            onClick={() => setMoreOpen((v) => !v)}
          >
            <MoreHorizontalIcon />
          </button>
          {moreOpen && (
            <div className="viewer-more-menu" role="menu" aria-label="PDF actions">
              <button
                type="button"
                role="menuitem"
                className={`popover-item ${thumbsOpen ? "is-active" : ""}`}
                onClick={() => { setThumbsOpen((v) => !v); setMoreOpen(false); }}
              >
                <span>{thumbsOpen ? "Hide Page Thumbnails" : "Show Page Thumbnails"}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="popover-item"
                onClick={() => { updateScale(1); setMoreOpen(false); }}
              >
                <span>Actual Size (100%)</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="popover-item"
                onClick={() => { void fitWidth(); setMoreOpen(false); }}
              >
                <span>Fit Width</span>
              </button>
              <div className="popover-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className={`popover-item ${annotateOpen ? "is-active" : ""}`}
                onClick={() => { setAnnotateOpen((v) => !v); setMoreOpen(false); }}
              >
                <span>{annotateOpen ? "Hide Annotations Bar" : "Annotations"}</span>
                {annotations.length > 0 && <span className="popover-kbd">{annotations.length}</span>}
              </button>
              <button
                type="button"
                role="menuitem"
                className="popover-item"
                disabled={busy}
                onClick={() => { setMoreOpen(false); void rotateCurrentPage(90); }}
              >
                <span>Rotate Page 90 deg</span>
              </button>
              {onOpenESign && (
                <button
                  type="button"
                  role="menuitem"
                  className="popover-item"
                  onClick={() => { setMoreOpen(false); onOpenESign(); }}
                >
                  <span>Fill &amp; Sign PDF...</span>
                </button>
              )}
              {formFields.length > 0 && (
                <button
                  type="button"
                  role="menuitem"
                  className={`popover-item ${formsOpen ? "is-active" : ""}`}
                  onClick={() => { setFormsOpen((v) => !v); setMoreOpen(false); }}
                >
                  <span>Form Fields ({formFields.length})</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {isAnnotateActive && (
        <div className="editor-subtoolbar pdf-annotate-bar">
          {(
            [
              ["select", "Select"],
              ["highlight", "Highlight"],
              ["underline", "Underline"],
              ["strike", "Strike"],
              ["note", "Note"],
              ["text", "Text"],
              ["rect", "Rect"],
              ["arrow", "Arrow"],
              ["ink", "Ink"],
            ] as Array<[PdfTool, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              className={`mac-btn pill-tool ${tool === id ? "active" : ""}`}
              type="button"
              onClick={() => setTool(id)}
            >
              {label}
            </button>
          ))}
          {(tool === "text" || tool === "note") && (
            <input
              className="mac-search compact"
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder={tool === "note" ? "Comment..." : "Text..."}
            />
          )}
          {tool !== "select" && (
            <div className="swatch-row">
              {(tool === "highlight" || tool === "note"
                ? ["#D2FC59", "#DAD9FB", "#FDE047"]
                : ["#17161B", "#3760F9", "#DC2626"]
              ).map((c) => {
                const isActiveSwatch =
                  tool === "highlight" || tool === "note"
                    ? highlightColor === c
                    : noteColor === c;
                return (
                  <button
                    key={c}
                    type="button"
                    className={`color-dot ${isActiveSwatch ? "active" : ""}`}
                    style={{ background: c }}
                    onClick={() => {
                      if (tool === "highlight" || tool === "note") setHighlightColor(c);
                      else setNoteColor(c);
                    }}
                    title={c}
                  />
                );
              })}
            </div>
          )}
          {editMode && (
            <>
              <span className="toolbar-divider" />
              <button
                className="mac-btn pill-tool"
                type="button"
                disabled={busy}
                onClick={() => void rotateCurrentPage(90)}
              >
                Rotate 90°
              </button>
              <button
                className="mac-btn pill-tool"
                type="button"
                disabled={busy || pageNum <= 1}
                onClick={() => void moveCurrentPage(-1)}
              >
                Move Up
              </button>
              <button
                className="mac-btn pill-tool"
                type="button"
                disabled={busy || pageNum >= pageCount}
                onClick={() => void moveCurrentPage(1)}
              >
                Move Down
              </button>
              <button
                className="mac-btn pill-tool"
                type="button"
                disabled={busy || pageCount <= 1}
                onClick={() => void deleteCurrentPage()}
              >
                Delete Page
              </button>
              <button
                className="mac-btn pill-tool"
                type="button"
                disabled={busy}
                onClick={() => mergeInputRef.current?.click()}
              >
                Merge PDF
              </button>
              <input
                ref={mergeInputRef}
                type="file"
                accept="application/pdf,.pdf"
                hidden
                onChange={(e) => void handleMergePdf(e)}
              />
              {formFields.length > 0 && (
                <button
                  className={`mac-btn pill-tool ${formsOpen ? "active" : ""}`}
                  type="button"
                  onClick={() => setFormsOpen((v) => !v)}
                >
                  Forms ({formFields.length})
                </button>
              )}
            </>
          )}
          <span className="toolbar-spacer" />
          <button
            className="mac-btn pill-tool"
            type="button"
            disabled={busy || (annHistory.past.length === 0 && undoStack.length === 0)}
            onClick={() => {
              if (annHistory.past.length > 0) handleAnnotateUndo();
              else void handleUndo();
            }}
          >
            Undo
          </button>
          <button
            className="mac-btn pill-tool"
            type="button"
            disabled={busy || (annHistory.future.length === 0 && redoStack.length === 0)}
            onClick={() => {
              if (annHistory.future.length > 0) handleAnnotateRedo();
              else void handleRedo();
            }}
          >
            Redo
          </button>
        </div>
      )}

      {error && <div className="viewer-inline-error">{error}</div>}

      <div className="pdf-body">
        {thumbsOpen && pageCount > 0 && (
          <aside className="pdf-thumbs-sidebar" aria-label="PDF page thumbnails">
            {Array.from({ length: pageCount }, (_, i) => i + 1).map((p) => (
              <PdfThumbnail
                key={p}
                doc={docRef.current}
                pageNum={p}
                active={p === pageNum}
                dropIndicator={thumbDrag && thumbDrag.overPage === p ? thumbDrag.side : null}
                revision={revision}
                onClick={() => setPageNum(p)}
                onDragStart={(e) => {
                  e.stopPropagation();
                  e.dataTransfer.setData("application/x-folio-pdf-page", String(p));
                  e.dataTransfer.effectAllowed = "move";
                  setThumbDrag({ fromPage: p, overPage: p, side: "below" });
                }}
                onDragOver={(e) => {
                  if (!thumbDrag) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const side = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
                  if (thumbDrag.overPage !== p || thumbDrag.side !== side) {
                    setThumbDrag({ ...thumbDrag, overPage: p, side });
                  }
                }}
                onDrop={(e) => {
                  if (!thumbDrag) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const fromPage = thumbDrag.fromPage;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const side = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
                  setThumbDrag(null);
                  if (fromPage === p) return;
                  let targetPage = side === "above" ? p : p + 1;
                  if (fromPage < targetPage) targetPage -= 1;
                  if (targetPage !== fromPage) {
                    void reorderPage(fromPage, targetPage);
                  }
                }}
                onDragEnd={() => setThumbDrag(null)}
              />
            ))}
          </aside>
        )}

        <div className="pdf-canvas-wrap" ref={stageRef}>
          {loading && !error && (
            <div
              className="doc-loading-card inline-pdf-loading"
              data-select-exclude="true"
              role="status"
              aria-live="polite"
            >
              <div className="spinner-ring" aria-hidden="true" />
              <div>
                <strong>Rendering PDF pages...</strong>
                <p>Preparing text layer and thumbnails.</p>
              </div>
            </div>
          )}
          <div
            ref={pageContainerRef}
            className={`pdf-page-container ${isAnnotateActive && tool !== "select" ? `tool-${tool}` : ""}`}
            data-rendered-page={renderedPage ?? undefined}
            style={{ display: loading || !pageCount ? "none" : "inline-block" }}
            onMouseDown={handleOverlayMouseDown}
            onMouseMove={handleOverlayMouseMove}
            onMouseUp={handleOverlayMouseUp}
          >
            <canvas ref={canvasRef} />
            <div ref={textLayerRef} className="pdf-text-layer" data-doc-select-root="true" />
            {annotations.some((ann) => ann.page === pageNum) && (
              <div className="pdf-page-pin-cluster" data-select-exclude="true">
                <PinCluster
                  label="Notes"
                  align="right"
                  compact
                  items={annotations
                    .filter((ann) => ann.page === pageNum)
                    .map((ann) => ({
                      id: ann.id,
                      label: ann.comment || ann.text || ann.type,
                      shortLabel: ann.type.slice(0, 1).toUpperCase(),
                      meta: ann.type,
                      color: ann.color,
                    }))}
                  onSelect={() => setAnnotateOpen(true)}
                />
              </div>
            )}
            <svg
              className="pdf-annotations-layer"
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <marker
                  id="folio-arrow-head"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" />
                </marker>
              </defs>
              {annotations
                .filter((ann) => ann.page === pageNum)
                .map((ann) => {
                  const x = ann.rect.x * 1000;
                  const y = ann.rect.y * 1000;
                  const w = ann.rect.width * 1000;
                  const h = ann.rect.height * 1000;
                  if (ann.type === "highlight") {
                    return (
                      <rect
                        key={ann.id}
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        fill={ann.color}
                        fillOpacity={0.38}
                        rx={3}
                      />
                    );
                  }
                  if (ann.type === "underline") {
                    return (
                      <line
                        key={ann.id}
                        x1={x}
                        y1={y + h}
                        x2={x + w}
                        y2={y + h}
                        stroke={ann.color}
                        strokeWidth={4}
                        strokeLinecap="round"
                      />
                    );
                  }
                  if (ann.type === "strike") {
                    return (
                      <line
                        key={ann.id}
                        x1={x}
                        y1={y + h / 2}
                        x2={x + w}
                        y2={y + h / 2}
                        stroke={ann.color}
                        strokeWidth={4}
                        strokeLinecap="round"
                      />
                    );
                  }
                  if (ann.type === "shape" && ann.shapeKind === "rect") {
                    return (
                      <rect
                        key={ann.id}
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        fill="none"
                        stroke={ann.color}
                        strokeWidth={4}
                      />
                    );
                  }
                  if (ann.type === "shape" && ann.shapeKind === "arrow") {
                    return (
                      <line
                        key={ann.id}
                        x1={x}
                        y1={y}
                        x2={x + w}
                        y2={y + h}
                        stroke={ann.color}
                        strokeWidth={4}
                        markerEnd="url(#folio-arrow-head)"
                      />
                    );
                  }
                  if (ann.type === "ink" && ann.points && ann.points.length >= 2) {
                    const pts = ann.points
                      .map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`)
                      .join(" ");
                    return (
                      <polyline
                        key={ann.id}
                        points={pts}
                        fill="none"
                        stroke={ann.color}
                        strokeWidth={4}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    );
                  }
                  if (ann.type === "note") {
                    return (
                      <g key={ann.id}>
                        <rect
                          x={x}
                          y={y}
                          width={28}
                          height={28}
                          rx={4}
                          fill={ann.color}
                          stroke="#17161B"
                          strokeWidth={2}
                        />
                        <line x1={x + 6} y1={y + 10} x2={x + 22} y2={y + 10} stroke="#17161B" strokeWidth={2} />
                        <line x1={x + 6} y1={y + 17} x2={x + 18} y2={y + 17} stroke="#17161B" strokeWidth={2} />
                      </g>
                    );
                  }
                  return null;
                })}
              {inkDraft && inkDraft.length >= 2 && (
                <polyline
                  points={inkDraft
                    .map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`)
                    .join(" ")}
                  fill="none"
                  stroke={noteColor}
                  strokeWidth={4}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </svg>
            {annotations
              .filter((ann) => ann.page === pageNum && ann.type === "freetext")
              .map((ann) => (
                <div
                  key={ann.id}
                  className="pdf-freetext-chip"
                  data-select-exclude="true"
                  style={{
                    left: `${ann.rect.x * 100}%`,
                    top: `${ann.rect.y * 100}%`,
                    color: ann.color,
                  }}
                >
                  {ann.text || "Note"}
                </div>
              ))}
            {citation && citation.page === pageNum && renderedPage === pageNum && (
              <CitationHighlightOverlay layer={textLayerRef} page={pageNum} snippet={citation.snippet}
                revision={textRevision} dismiss={() => setCitation(undefined)} />
            )}
            {dragRect && (
              <div
                className="pdf-drag-rect"
                style={{
                  left: Math.min(dragRect.startX, dragRect.endX),
                  top: Math.min(dragRect.startY, dragRect.endY),
                  width: Math.abs(dragRect.endX - dragRect.startX),
                  height: Math.abs(dragRect.endY - dragRect.startY),
                  background: tool === "highlight" ? activeInkColor : "transparent",
                  border: tool === "highlight" ? "none" : `2px solid ${activeInkColor}`,
                }}
              />
            )}
          </div>
        </div>

        {editMode && formsOpen && formFields.length > 0 && (
          <aside className="pdf-forms-sidebar" aria-label="PDF form fields">
            <div className="sidebar-section-label">Form Fields</div>
            <div className="pdf-forms-list">
              {formFields.map((field) => (
                <label key={field.name} className="pdf-form-row">
                  <span className="pdf-form-name">{field.name}</span>
                  {field.kind === "checkbox" ? (
                    <input
                      type="checkbox"
                      checked={Boolean(field.value)}
                      onChange={(e) => void handleFormFieldCommit(field, e.target.checked)}
                    />
                  ) : field.kind === "dropdown" || field.kind === "radio" ? (
                    <select
                      className="mac-select"
                      value={String(field.value)}
                      onChange={(e) => void handleFormFieldCommit(field, e.target.value)}
                    >
                      <option value="">Select...</option>
                      {(field.options ?? []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="mac-search full"
                      defaultValue={String(field.value)}
                      onBlur={(e) => {
                        if (e.target.value !== String(field.value)) {
                          void handleFormFieldCommit(field, e.target.value);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.currentTarget.blur();
                        }
                      }}
                    />
                  )}
                </label>
              ))}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
});
