import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  base64ToUint8,
  formatBytes,
  formatError,
  uint8ToBase64,
} from "../lib/format";
import {
  convertWithPandoc,
  csvToXlsx,
  detectPandoc,
  promptSaveAs,
  readBinaryFile,
  readPdfBytes,
  writeBinaryFile,
} from "../lib/ipc";
import {
  convertTextCase,
  csvToJson,
  formatJson,
  jsonToCsv,
  processImageDataUrl,
  type TextCaseMode,
} from "../lib/docTools";
import {
  compressPdf,
  deletePdfPages,
  extractPdfText,
  imagesToPdf,
  insertBlankPage,
  type BlankSize,
  mergePdfs,
  parsePageRanges,
  renderPdfPagesToPngs,
  rotatePdfPages,
  signPdf,
  splitPdf,
  watermarkPdf,
} from "../lib/pdfTools";
import { AnimatedList } from "./FolioMotionKit";
import { JsonToolPanel } from "./JsonToolPanel";
import { PdfInspectionView } from "./PdfInspectionView";
import { PdfRedactionView } from "./PdfRedactionView";
import type { DocKind } from "../types/document";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  ExportIcon,
  FileTextIcon,
  ImageIcon,
  SearchIcon,
  TrashIcon,
} from "./Icons";

export type ToolCategory = "PDF" | "Convert" | "Text & Data" | "Image";
export type ToolCategoryFilter = "All" | ToolCategory;
export type ToolSortMode = "recommended" | "name" | "category";

export type ToolId =
  | "json-schema"
  | "json-yaml"
  | "pdf-json"
  | "pdf-inspect"
  | "pdf-redact"
  | "pdf-blank"
  | "json-table"
  | "pdf-merge"
  | "pdf-split"
  | "pdf-rotate-delete"
  | "pdf-compress"
  | "pdf-extract-text"
  | "pdf-to-png"
  | "pdf-watermark"
  | "pdf-sign"
  | "images-to-pdf"
  | "convert-pandoc"
  | "text-case"
  | "json-format"
  | "csv-json"
  | "image-convert";

export interface DocumentToolDef {
  id: ToolId;
  category: ToolCategory;
  name: string;
  description: string;
  keywords: string;
}

export const DOCUMENT_TOOLS: DocumentToolDef[] = [
  {
    id: "pdf-inspect",
    category: "PDF",
    name: "Inspect PDF",
    description: "Check page types, find pages needing OCR and extract Markdown or tables.",
    keywords: "pdf inspect scanned text image classification confidence markdown tables csv ocr",
  },
  {
    id: "pdf-json",
    category: "PDF",
    name: "Inspect PDF -> JSON",
    description: "Review pages, tables and metadata, then copy or save the JSON report.",
    keywords: "inspect structured report export",
  },
  {
    id: "json-schema",
    category: "Text & Data",
    name: "JSON Schema Validator",
    description: "Check JSON against a schema and locate problems by path.",
    keywords: "validate schema properties types required",
  },
  {
    id: "json-yaml",
    category: "Convert",
    name: "JSON <-> YAML Converter",
    description: "Convert structured data between JSON and YAML.",
    keywords: "yml import export",
  },
  {
    id: "pdf-redact",
    category: "PDF",
    name: "Redact PDF PII",
    description: "Find personal information and custom terms before saving a redacted copy.",
    keywords: "pdf privacy permanent redact email phone credit card ssn ipv4",
  },
  {
    id: "pdf-blank",
    category: "PDF",
    name: "Insert Blank Page",
    description: "Add a blank page anywhere in a new copy of your PDF.",
    keywords: "pdf insert page blank append a4 letter",
  },
  {
    id: "pdf-merge",
    category: "PDF",
    name: "Merge PDFs",
    description: "Combine two or more PDF files into a single new PDF.",
    keywords: "pdf merge combine join concat append",
  },
  {
    id: "pdf-split",
    category: "PDF",
    name: "Split / Extract Pages",
    description: "Extract page ranges like 1-3, 5 into a new PDF.",
    keywords: "pdf split extract pages range slice",
  },
  {
    id: "pdf-rotate-delete",
    category: "PDF",
    name: "Rotate / Delete Pages",
    description: "Rotate pages by 90, 180, or 270 degrees or remove pages.",
    keywords: "pdf rotate delete remove pages orientation",
  },
  {
    id: "pdf-compress",
    category: "PDF",
    name: "Compress PDF",
    description: "Re-serialize with object streams to reduce PDF size.",
    keywords: "pdf compress optimize shrink size",
  },
  {
    id: "pdf-extract-text",
    category: "PDF",
    name: "Extract PDF Text",
    description: "Extract selectable text from every page of a PDF.",
    keywords: "pdf text extract copy ocr txt",
  },
  {
    id: "pdf-to-png",
    category: "PDF",
    name: "Render PDF Pages to PNG",
    description: "Render chosen PDF pages to crisp PNG images.",
    keywords: "pdf png image render export pages",
  },
  {
    id: "pdf-watermark",
    category: "PDF",
    name: "Watermark PDF",
    description: "Stamp a diagonal text watermark across all pages.",
    keywords: "pdf watermark stamp draft confidential text",
  },
  {
    id: "pdf-sign",
    category: "PDF",
    name: "E-Sign PDF",
    description: "Fill & Sign with SHA-256 audit trail, Keychain signature, or prepare signature request placeholders.",
    keywords: "pdf sign esign signature draw handwrite stamp keychain audit trail",
  },
  {
    id: "images-to-pdf",
    category: "PDF",
    name: "Images to PDF",
    description: "Pack PNG or JPEG images into a multi-page PDF.",
    keywords: "images png jpg jpeg to pdf convert combine",
  },
  {
    id: "convert-pandoc",
    category: "Convert",
    name: "Document Conversions & Pandoc",
    description: "Quick MD, DOCX, HTML, PDF, CSV, XLSX launchers and optional external Pandoc.",
    keywords: "convert pandoc md docx html pdf csv xlsx export",
  },
  {
    id: "text-case",
    category: "Text & Data",
    name: "Text Case Converter",
    description: "Switch text between upper, lower, title, sentence, camel, snake, and kebab.",
    keywords: "text case upper lower title sentence camel snake kebab",
  },
  {
    id: "json-format",
    category: "Text & Data",
    name: "JSON Formatter / Validator",
    description: "Pretty-print, minify, sort keys, and validate JSON.",
    keywords: "json format pretty minify validate sort keys",
  },
  {
    id: "json-table",
    category: "Text & Data",
    name: "JSON Array to CSV / XLSX",
    description: "Turn an array of JSON objects into a CSV file or an Excel workbook.",
    keywords: "json table spreadsheet excel export convert csv xlsx",
  },
  {
    id: "csv-json",
    category: "Text & Data",
    name: "CSV <-> JSON Converter",
    description: "Convert delimited CSV or TSV tables to JSON and back.",
    keywords: "csv tsv json convert delimiter table data",
  },
  {
    id: "image-convert",
    category: "Image",
    name: "Image Resize / Convert / Compress",
    description: "Resize with aspect lock and export PNG, JPEG, or WebP.",
    keywords: "image resize convert compress png jpg jpeg webp quality",
  },
];

const CATEGORY_FILTERS: ToolCategoryFilter[] = ["All", "PDF", "Convert", "Text & Data", "Image"];
const CASE_MODES: Array<{ id: TextCaseMode; label: string }> = [
  { id: "upper", label: "UPPER" },
  { id: "lower", label: "lower" },
  { id: "title", label: "Title" },
  { id: "sentence", label: "Sentence" },
  { id: "camel", label: "camelCase" },
  { id: "snake", label: "snake_case" },
  { id: "kebab", label: "kebab-case" },
];

function fileNameFromPath(p: string): string {
  const idx = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  return idx >= 0 ? p.slice(idx + 1) : p;
}

function replaceExt(pathOrName: string | null, nextExt: string): string {
  const base = pathOrName ?? "output";
  const dot = base.lastIndexOf(".");
  const sep = Math.max(base.lastIndexOf("/"), base.lastIndexOf("\\"));
  const stem = dot > sep ? base.slice(0, dot) : base;
  return `${stem}.${nextExt}`;
}

function mimeFromImagePath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".bmp")) return "image/bmp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  return "image/png";
}

function dataUrlToBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(",");
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

function textToBase64(text: string): string {
  return uint8ToBase64(new TextEncoder().encode(text));
}

function extForImageMime(mime: "image/png" | "image/jpeg" | "image/webp"): string {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/webp") return "webp";
  return "png";
}

interface Props {
  open: boolean;
  initialToolId: ToolId | null;
  onClearInitialTool?: () => void;
  onClose: () => void;
  activeDocId: string | null;
  activeDocKind: DocKind | null;
  activeFileName: string | null;
  activeFilePath: string | null;
  getContextText: () => string;
  onOpenExportModal: () => void;
  onPdfCitation: (path: string, page: number, snippet: string) => void;
  onPrintPdf: () => void;
  onOpenESign?: () => void;
  onNotify: (message: string) => void;
}

export function ToolsDrawer({
  open,
  initialToolId,
  onClearInitialTool,
  onClose,
  activeDocId,
  activeDocKind,
  activeFileName,
  activeFilePath,
  getContextText,
  onOpenExportModal,
  onPdfCitation,
  onPrintPdf,
  onOpenESign,
  onNotify,
}: Props) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<ToolCategoryFilter>("All");
  const [sortMode, setSortMode] = useState<ToolSortMode>("recommended");
  const [activeTool, setActiveTool] = useState<ToolId | null>(null);

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Pandoc state
  const [pandocVersion, setPandocVersion] = useState<string | null | undefined>(undefined);
  const [pandocInputPath, setPandocInputPath] = useState<string | null>(null);
  const [pandocTargetFormat, setPandocTargetFormat] = useState("docx");

  // PDF multi-file / single-file state
  const [mergePaths, setMergePaths] = useState<string[]>([]);
  const [pdfSourcePath, setPdfSourcePath] = useState<string | null>(null);
  const [blankSize, setBlankSize] = useState<BlankSize>("match");
  const [blankPosition, setBlankPosition] = useState("1");
  const [pageRangeSpec, setPageRangeSpec] = useState("1");
  const [rotateDegrees, setRotateDegrees] = useState<90 | 180 | 270>(90);
  const [pdfCompressInfo, setPdfCompressInfo] = useState<{ before: number; after: number } | null>(null);
  const [extractedText, setExtractedText] = useState("");
  const [renderScale, setRenderScale] = useState(1.5);
  const [renderedPngs, setRenderedPngs] = useState<Array<{ page: number; dataUrl: string }>>([]);
  const [watermarkText, setWatermarkText] = useState("CONFIDENTIAL");
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.2);

  // Signature state
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const isDrawingRef = useRef(false);
  const [sigMode, setSigMode] = useState<"draw" | "type">("draw");
  const [sigTyped, setSigTyped] = useState("");
  const [sigHasInk, setSigHasInk] = useState(false);
  const [sigPageNumber, setSigPageNumber] = useState(1);
  const [sigPlacement, setSigPlacement] = useState<"bottom-right" | "bottom-left" | "bottom-center">("bottom-right");

  // Images to PDF state
  const [imagesToPdfPaths, setImagesToPdfPaths] = useState<string[]>([]);

  // Text & Data state
  const [tableInput, setTableInput] = useState("");
  const [caseInput, setCaseInput] = useState("");
  const [caseMode, setCaseMode] = useState<TextCaseMode>("title");
  const [jsonInput, setJsonInput] = useState("");
  const [jsonMode, setJsonMode] = useState<"pretty" | "minify">("pretty");
  const [jsonSortKeys, setJsonSortKeys] = useState(false);
  const [jsonOutput, setJsonOutput] = useState("");
  const [csvDirection, setCsvDirection] = useState<"csv-to-json" | "json-to-csv">("csv-to-json");
  const [csvDelimiter, setCsvDelimiter] = useState<"," | ";" | "\t">(",");
  const [csvInput, setCsvInput] = useState("");
  const [csvOutput, setCsvOutput] = useState("");

  // Image converter state
  const [imgSourcePath, setImgSourcePath] = useState<string | null>(null);
  const [imgSourceDataUrl, setImgSourceDataUrl] = useState<string | null>(null);
  const [imgSourceBytes, setImgSourceBytes] = useState<number>(0);
  const [imgWidth, setImgWidth] = useState<string>("");
  const [imgHeight, setImgHeight] = useState<string>("");
  const [imgLockAspect, setImgLockAspect] = useState(true);
  const [supportsWebp] = useState(() => document.createElement("canvas").toDataURL("image/webp").startsWith("data:image/webp;"));
  const [imgFormat, setImgFormat] = useState<"image/png" | "image/jpeg" | "image/webp">(supportsWebp ? "image/webp" : "image/png");
  const [imgQuality, setImgQuality] = useState(0.85);
  const [imgResult, setImgResult] = useState<{
    dataUrl: string;
    width: number;
    height: number;
    bytes: number;
    format: "image/png" | "image/jpeg" | "image/webp";
  } | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  const clearFeedback = useCallback(() => {
    setError(null);
    setStatus(null);
  }, []);

  useEffect(() => {
    if (!open) return;
    if (initialToolId) {
      setActiveTool(initialToolId);
      onClearInitialTool?.();
    }
  }, [open, initialToolId, onClearInitialTool]);

  useEffect(() => {
    if (!open) return;
    const target = activeTool ? backRef.current : searchRef.current;
    // WebKit applies drawer visibility after the first frame.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => target?.focus({ preventScroll: true }));
    });
    return () => cancelAnimationFrame(frame);
  }, [open, activeTool]);

  useEffect(() => {
    if (!open) return;
    clearFeedback();
  }, [activeTool, open, clearFeedback]);

  // Detect optional external pandoc when drawer opens or Convert tool opens.
  useEffect(() => {
    if (!open) return;
    if (activeTool !== "convert-pandoc") return;
    let cancelled = false;
    void detectPandoc()
      .then((ver) => {
        if (!cancelled) setPandocVersion(ver ?? null);
      })
      .catch(() => {
        if (!cancelled) setPandocVersion(null);
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeTool]);

  // Seed once on entry so clearing an input never repopulates it.
  useEffect(() => {
    if (!open) return;
    const ctx = getContextText();
    if (activeTool === "text-case" && ctx) setCaseInput(ctx);
    if (activeTool === "json-format" && (activeDocKind === "json" || /^[{\[]/.test(ctx.trim()))) setJsonInput(ctx);
    if (activeTool === "json-table" && activeDocKind === "json") setTableInput(ctx);
    if (activeTool !== "csv-json") return;
    if (activeDocKind === "json") {
      setCsvDirection("json-to-csv");
      setCsvInput(ctx);
    } else if ((activeDocKind === "csv" || activeDocKind === "tsv") && activeFilePath) {
      let cancelled = false;
      setCsvDirection("csv-to-json");
      setCsvDelimiter(activeDocKind === "tsv" ? "\t" : ",");
      void readBinaryFile(activeFilePath).then(data => {
        if (!cancelled) setCsvInput(new TextDecoder().decode(base64ToUint8(data)));
      }).catch(err => { if (!cancelled) setError(formatError(err)); });
      return () => { cancelled = true; };
    }
  }, [open, activeTool, activeDocKind, activeFilePath, getContextText]);

  useEffect(() => { setCsvOutput(""); }, [csvInput, csvDirection, csvDelimiter]);
  useEffect(() => { setJsonOutput(""); }, [jsonInput, jsonMode, jsonSortKeys]);
  useEffect(() => { setImgResult(null); }, [imgFormat, imgHeight, imgWidth, imgQuality, imgLockAspect]);
  useEffect(() => { setSigHasInk(false); }, [sigMode, activeTool]);

  // Auto-load active image tab when opening the image tool.
  useEffect(() => {
    if (!open || activeTool !== "image-convert") return;
    if (imgSourceDataUrl || activeDocKind !== "image" || !activeFilePath) return;
    let cancelled = false;
    void readBinaryFile(activeFilePath)
      .then((b64) => {
        if (cancelled) return;
        const mime = mimeFromImagePath(activeFilePath);
        const bytes = base64ToUint8(b64);
        setImgSourcePath(activeFilePath);
        setImgSourceBytes(bytes.byteLength);
        setImgSourceDataUrl(`data:${mime};base64,${b64}`);
      })
      .catch(() => {
        // User can manually pick an image file.
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeTool, activeDocKind, activeFilePath, imgSourceDataUrl]);

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = DOCUMENT_TOOLS.filter((tool) => {
      if (category !== "All" && tool.category !== category) return false;
      if (!q) return true;
      return (
        tool.name.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q) ||
        tool.keywords.toLowerCase().includes(q)
      );
    });
    if (sortMode === "name") {
      return [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    if (sortMode === "category") {
      return [...list].sort(
        (a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)
      );
    }
    return list;
  }, [query, category, sortMode]);

  const activeToolDef = DOCUMENT_TOOLS.find((t) => t.id === activeTool) ?? null;
  const hasActivePdf = activeDocKind === "pdf" && Boolean(activeDocId);

  const source = pdfSourcePath ?? (hasActivePdf ? activeFilePath : null);
  const sourceName = source ? fileNameFromPath(source) : activeFileName;

  useEffect(() => {
    setPdfSourcePath(null);
    setImgSourcePath(null);
    setImgSourceDataUrl(null);
    setImgResult(null);
  }, [activeDocId]);

  useEffect(() => {
    setPdfCompressInfo(null);
    setRenderedPngs([]);
    setExtractedText("");
  }, [source]);

  const loadPdfSourceBytes = async (): Promise<{ bytes: Uint8Array; name: string }> => {
    if (pdfSourcePath) {
      const b64 = await readBinaryFile(pdfSourcePath);
      return { bytes: base64ToUint8(b64), name: fileNameFromPath(pdfSourcePath) };
    }
    if (hasActivePdf && activeDocId) {
      const b64 = await readPdfBytes(activeDocId);
      return { bytes: base64ToUint8(b64), name: activeFileName ?? "document.pdf" };
    }
    throw new Error("Open a PDF tab or pick a PDF file first.");
  };

  const pickSinglePdf = async () => {
    clearFeedback();
    const selected = await openDialog({
      multiple: false,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (typeof selected === "string" && selected) {
      setPdfSourcePath(selected);
      setPdfCompressInfo(null);
      setRenderedPngs([]);
    }
  };

  const pickMultiplePdfs = async () => {
    clearFeedback();
    const selected = await openDialog({
      multiple: true,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (Array.isArray(selected) && selected.length > 0) {
      setMergePaths((prev) => [...prev, ...selected.filter((p) => typeof p === "string")]);
    }
  };

  const pickImagesForPdf = async () => {
    clearFeedback();
    const selected = await openDialog({
      multiple: true,
      filters: [{ name: "Images (PNG/JPG)", extensions: ["png", "jpg", "jpeg"] }],
    });
    if (Array.isArray(selected) && selected.length > 0) {
      setImagesToPdfPaths((prev) => [...prev, ...selected.filter((p) => typeof p === "string")]);
    }
  };

  const saveNewFile = async (opts: {
    defaultName: string;
    filterName: string;
    ext: string;
    base64: string;
    successMessage: string;
  }) => {
    const outPath = await promptSaveAs({
      defaultPath: opts.defaultName,
      filterName: opts.filterName,
      extensions: [opts.ext],
    });
    if (!outPath) return false;
    await writeBinaryFile(outPath, opts.base64, true);
    setStatus(`${opts.successMessage} (${fileNameFromPath(outPath)})`);
    onNotify(`${opts.successMessage}`);
    return true;
  };

  const savePdfCopy = async (bytes: Uint8Array, suffix: string) => {
    await saveNewFile({
      defaultName: replaceExt(sourceName, `${suffix}.pdf`),
      filterName: "PDF",
      ext: "pdf",
      base64: uint8ToBase64(bytes),
      successMessage: "Saved PDF copy",
    });
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus(`Copied ${label} to clipboard.`);
      onNotify(`Copied ${label}.`);
    } catch {
      setError("Clipboard permission denied.");
    }
  };

  const runAsync = async (fn: () => Promise<void>) => {
    clearFeedback();
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusy(false);
    }
  };

  // Signature canvas pointer handlers
  const sigCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleSigPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = sigCanvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = sigCanvasPoint(e);
    ctx.strokeStyle = "#17161b";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
  };

  const handleSigPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const ctx = sigCanvasRef.current?.getContext("2d");
    if (!ctx) return;
    const pt = sigCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    setSigHasInk(true);
  };

  const handleSigPointerUp = () => {
    isDrawingRef.current = false;
  };

  const clearSigCanvas = () => {
    const canvas = sigCanvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setSigHasInk(false);
  };

  const buildSignatureDataUrl = (): string => {
    if (sigMode === "draw") {
      const canvas = sigCanvasRef.current;
      if (!canvas || !sigHasInk) {
        throw new Error("Draw your signature on the pad first.");
      }
      return canvas.toDataURL("image/png");
    }
    const text = sigTyped.trim();
    if (!text) {
      throw new Error("Type a signature first.");
    }
    const off = document.createElement("canvas");
    off.width = 480;
    off.height = 140;
    const ctx = off.getContext("2d");
    if (!ctx) throw new Error("Could not create canvas context.");
    ctx.clearRect(0, 0, off.width, off.height);
    ctx.fillStyle = "#17161b";
    ctx.font = "italic 600 52px Georgia, 'Times New Roman', serif";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 20, off.height / 2);
    return off.toDataURL("image/png");
  };

  const renderPdfSourceControl = () => (
    <div className="tool-source-box">
      <div className="tool-source-label">Source PDF</div>
      <div className="tool-source-row">
        <span className="tool-source-name">
          {pdfSourcePath
            ? fileNameFromPath(pdfSourcePath)
            : hasActivePdf
              ? `${activeFileName ?? "Active PDF"} (active tab)`
              : "No PDF selected"}
        </span>
        <div className="tool-source-btns">
          <button className="mac-btn tool-btn-sm" type="button" disabled={busy} onClick={() => void runAsync(pickSinglePdf)}>
            Pick PDF
          </button>
          {pdfSourcePath && hasActivePdf && (
            <button
              className="mac-btn tool-btn-sm"
              type="button"
              disabled={busy}
              onClick={() => setPdfSourcePath(null)}
            >
              Use Tab
            </button>
          )}
        </div>
      </div>
    </div>
  );

  const renderToolWorkspace = () => {
    switch (activeTool) {
      case "json-schema":
      case "json-yaml":
        return open && <JsonToolPanel key={activeTool} schema={activeTool === "json-schema"}
          initial={activeDocKind === "json" ? getContextText() : ""} busy={busy} run={runAsync} copy={copyText}
          save={async (text, ext) => {
            await saveNewFile({ defaultName: "converted." + ext, filterName: ext.toUpperCase(), ext,
              base64: textToBase64(text), successMessage: "Saved " + ext.toUpperCase() });
          }} />;

      case "pdf-json":
      case "pdf-inspect":
        return (
          <div className="tool-panel">
            {renderPdfSourceControl()}
            {open && source && (
              <PdfInspectionView key={activeTool + source} path={source} busy={busy} copy={copyText}
                initialJson={activeTool === "pdf-json"} cite={(page, snippet) => onPdfCitation(source, page, snippet)}
                save={(content, ext) => void runAsync(async () => {
                  await saveNewFile({
                    defaultName: replaceExt(sourceName, ext),
                    filterName: ext === "json" ? "JSON" : "Markdown",
                    ext,
                    base64: textToBase64(content),
                    successMessage: ext === "json" ? "Saved JSON" : "Saved Markdown",
                  });
                })}
              />
            )}
          </div>
        );

      case "pdf-redact":
        return (
          <div className="tool-panel">
            {renderPdfSourceControl()}
            {open && (source || hasActivePdf) && (
              <PdfRedactionView key={source ?? activeDocId} busy={busy} run={runAsync}
                load={loadPdfSourceBytes} save={bytes => savePdfCopy(bytes, "redacted")} />
            )}
          </div>
        );

      case "pdf-blank":
        return (
          <div className="tool-panel">
            {renderPdfSourceControl()}
            <label className="drawer-row stacked">
              <span className="drawer-label">New page number</span>
              <input type="number" className="tool-input" min={1} value={blankPosition}
                onChange={e => setBlankPosition(e.target.value)} />
            </label>
            <p className="tool-intro">Enter 1 for the first page or one past the last page to append.</p>
            <label className="drawer-row stacked">
              <span className="drawer-label">Page size</span>
              <select className="tool-input" value={blankSize} onChange={e => setBlankSize(e.target.value as BlankSize)}>
                <option value="match">Match adjacent page</option>
                <option>Letter</option>
                <option>A4</option>
              </select>
            </label>
            <button className="mac-btn primary" disabled={busy || (!source && !hasActivePdf) || !blankPosition}
              onClick={() => void runAsync(async () => {
                const { bytes } = await loadPdfSourceBytes();
                await savePdfCopy(await insertBlankPage(bytes, Number(blankPosition), blankSize), "inserted");
              })}>
              {busy ? "Inserting..." : "Insert & Save As..."}
            </button>
          </div>
        );

      case "json-table": {
        const exportTable = (ext: "csv" | "xlsx") => runAsync(async () => {
          const result = jsonToCsv(tableInput);
          if (!result.ok) throw new Error(result.error);
          if (!result.output.trim()) throw new Error("Include at least one object with a named field.");
          await saveNewFile({
            defaultName: `table.${ext}`,
            filterName: ext.toUpperCase(),
            ext,
            base64: ext === "csv" ? textToBase64(result.output) : await csvToXlsx(result.output),
            successMessage: `Exported ${result.rows} ${result.rows === 1 ? "row" : "rows"}`,
          });
        });
        return (
          <div className="tool-panel">
            <label className="drawer-row stacked">
              <span className="drawer-label">JSON array</span>
              <textarea className="tool-textarea is-mono" rows={12} value={tableInput}
                placeholder={'[{"name":"Alex","quantity":2}]'}
                onChange={e => { clearFeedback(); setTableInput(e.target.value); }} />
            </label>
            <div className="tool-action-row">
              <button className="mac-btn" disabled={busy} onClick={() => void exportTable("csv")}>Save as .csv</button>
              <button className="mac-btn primary" disabled={busy} onClick={() => void exportTable("xlsx")}>Save as .xlsx</button>
            </div>
          </div>
        );
      }

      case "pdf-merge":
        return (
          <div className="tool-panel">
            <p className="tool-intro">
              Pick two or more PDFs in order. Folio writes a brand new merged file without changing originals.
            </p>
            <button className="mac-btn" type="button" onClick={() => void runAsync(pickMultiplePdfs)}>
              Add PDF Files...
            </button>
            {mergePaths.length > 0 && (
              <ul className="tool-file-list">
                {mergePaths.map((p, idx) => (
                  <li key={`${p}-${idx}`} className="tool-file-item">
                    <span className="tool-file-name" title={p}>
                      {idx + 1}. {fileNameFromPath(p)}
                    </span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Remove ${fileNameFromPath(p)}`}
                      onClick={() => setMergePaths((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <TrashIcon size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button
              className="mac-btn primary"
              type="button"
              disabled={busy || mergePaths.length < 2}
              onClick={() =>
                void runAsync(async () => {
                  const list: Uint8Array[] = [];
                  for (const p of mergePaths) {
                    list.push(base64ToUint8(await readBinaryFile(p)));
                  }
                  const out = await mergePdfs(list);
                  await saveNewFile({
                    defaultName: "merged.pdf",
                    filterName: "PDF",
                    ext: "pdf",
                    base64: uint8ToBase64(out),
                    successMessage: `Merged ${list.length} PDFs`,
                  });
                })
              }
            >
              {busy ? "Merging..." : "Merge & Save As..."}
            </button>
          </div>
        );

      case "pdf-split":
        return (
          <div className="tool-panel">
            {renderPdfSourceControl()}
            <label className="drawer-row stacked">
              <span className="drawer-label">Pages to Extract</span>
              <input
                type="text"
                className="tool-input"
                value={pageRangeSpec}
                onChange={(e) => setPageRangeSpec(e.target.value)}
                placeholder="1-3, 5, 7-9"
              />
            </label>
            <button
              className="mac-btn primary"
              type="button"
              disabled={busy || (!pdfSourcePath && !hasActivePdf)}
              onClick={() =>
                void runAsync(async () => {
                  const src = await loadPdfSourceBytes();
                  const out = await splitPdf(src.bytes, pageRangeSpec);
                  await saveNewFile({
                    defaultName: replaceExt(src.name, "extracted.pdf"),
                    filterName: "PDF",
                    ext: "pdf",
                    base64: uint8ToBase64(out),
                    successMessage: "Extracted PDF pages",
                  });
                })
              }
            >
              {busy ? "Extracting..." : "Extract & Save As..."}
            </button>
          </div>
        );

      case "pdf-rotate-delete":
        return (
          <div className="tool-panel">
            {renderPdfSourceControl()}
            <label className="drawer-row stacked">
              <span className="drawer-label">Target Pages</span>
              <input
                type="text"
                className="tool-input"
                value={pageRangeSpec}
                onChange={(e) => setPageRangeSpec(e.target.value)}
                placeholder="1-2, 4 (leave blank to rotate all)"
              />
            </label>
            <div className="drawer-row stacked">
              <span className="drawer-label">Rotation Angle</span>
              <div className="tool-pill-row">
                {([90, 180, 270] as const).map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    className={`filter-pill ${rotateDegrees === deg ? "is-active" : ""}`}
                    onClick={() => setRotateDegrees(deg)}
                  >
                    {deg} deg
                  </button>
                ))}
              </div>
            </div>
            <div className="tool-action-row">
              <button
                className="mac-btn primary"
                type="button"
                disabled={busy || (!pdfSourcePath && !hasActivePdf)}
                onClick={() =>
                  void runAsync(async () => {
                    const src = await loadPdfSourceBytes();
                    let indices: number[] = [];
                    if (pageRangeSpec.trim()) {
                      const parsed = parsePageRanges(pageRangeSpec);
                      if (!parsed.ok) throw new Error(parsed.error);
                      indices = parsed.indices;
                    }
                    const out = await rotatePdfPages(src.bytes, indices, rotateDegrees);
                    await saveNewFile({
                      defaultName: replaceExt(src.name, "rotated.pdf"),
                      filterName: "PDF",
                      ext: "pdf",
                      base64: uint8ToBase64(out),
                      successMessage: `Rotated pages ${rotateDegrees} deg`,
                    });
                  })
                }
              >
                Rotate &amp; Save As...
              </button>
              <button
                className="mac-btn"
                type="button"
                disabled={busy || (!pdfSourcePath && !hasActivePdf)}
                onClick={() =>
                  void runAsync(async () => {
                    const src = await loadPdfSourceBytes();
                    const parsed = parsePageRanges(pageRangeSpec);
                    if (!parsed.ok) throw new Error(parsed.error);
                    const out = await deletePdfPages(src.bytes, parsed.indices);
                    await saveNewFile({
                      defaultName: replaceExt(src.name, "trimmed.pdf"),
                      filterName: "PDF",
                      ext: "pdf",
                      base64: uint8ToBase64(out),
                      successMessage: "Deleted selected pages",
                    });
                  })
                }
              >
                Delete Pages...
              </button>
            </div>
          </div>
        );

      case "pdf-compress":
        return (
          <div className="tool-panel">
            {renderPdfSourceControl()}
            <p className="tool-intro">
              Re-serializes PDF structures with object streams enabled into a new copy.
            </p>
            {pdfCompressInfo && (
              <div className="tool-metric-bar">
                <span>
                  Before: <strong className="tabular-val">{formatBytes(pdfCompressInfo.before)}</strong>
                </span>
                <span>
                  After: <strong className="tabular-val">{formatBytes(pdfCompressInfo.after)}</strong>
                </span>
              </div>
            )}
            <button
              className="mac-btn primary"
              type="button"
              disabled={busy || (!pdfSourcePath && !hasActivePdf)}
              onClick={() =>
                void runAsync(async () => {
                  const src = await loadPdfSourceBytes();
                  const result = await compressPdf(src.bytes);
                  setPdfCompressInfo({ before: result.beforeSize, after: result.afterSize });
                  await saveNewFile({
                    defaultName: replaceExt(src.name, "compressed.pdf"),
                    filterName: "PDF",
                    ext: "pdf",
                    base64: uint8ToBase64(result.bytes),
                    successMessage: "Saved compressed PDF",
                  });
                })
              }
            >
              {busy ? "Compressing..." : "Compress & Save As..."}
            </button>
          </div>
        );

      case "pdf-extract-text":
        return (
          <div className="tool-panel">
            {renderPdfSourceControl()}
            <button
              className="mac-btn primary"
              type="button"
              disabled={busy || (!pdfSourcePath && !hasActivePdf)}
              onClick={() =>
                void runAsync(async () => {
                  const src = await loadPdfSourceBytes();
                  const text = await extractPdfText(src.bytes);
                  setExtractedText(text);
                  setStatus("Extracted text from all pages.");
                })
              }
            >
              {busy ? "Extracting..." : "Extract Text"}
            </button>
            {extractedText && (
              <>
                <textarea
                  className="tool-textarea"
                  rows={9}
                  readOnly
                  value={extractedText}
                  aria-label="Extracted PDF text"
                />
                <div className="tool-action-row">
                  <button
                    className="mac-btn"
                    type="button"
                    onClick={() => void copyText(extractedText, "PDF text")}
                  >
                    <CopyIcon size={13} />
                    <span>Copy Text</span>
                  </button>
                  <button
                    className="mac-btn"
                    type="button"
                    onClick={() =>
                      void runAsync(async () => {
                        await saveNewFile({
                          defaultName: replaceExt(pdfSourcePath ?? activeFileName, "txt"),
                          filterName: "Plain Text",
                          ext: "txt",
                          base64: textToBase64(extractedText),
                          successMessage: "Saved extracted text",
                        });
                      })
                    }
                  >
                    Save As .txt
                  </button>
                </div>
              </>
            )}
          </div>
        );

      case "pdf-to-png":
        return (
          <div className="tool-panel">
            {renderPdfSourceControl()}
            <label className="drawer-row stacked">
              <span className="drawer-label">Pages (blank for all)</span>
              <input
                type="text"
                className="tool-input"
                value={pageRangeSpec}
                onChange={(e) => setPageRangeSpec(e.target.value)}
                placeholder="1-2"
              />
            </label>
            <div className="drawer-row">
              <span>Scale</span>
              <div className="tool-pill-row">
                {[1, 1.5, 2].map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`filter-pill ${renderScale === s ? "is-active" : ""}`}
                    onClick={() => setRenderScale(s)}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>
            <button
              className="mac-btn primary"
              type="button"
              disabled={busy || (!pdfSourcePath && !hasActivePdf)}
              onClick={() =>
                void runAsync(async () => {
                  const src = await loadPdfSourceBytes();
                  let indices: number[] = [];
                  if (pageRangeSpec.trim()) {
                    const parsed = parsePageRanges(pageRangeSpec);
                    if (!parsed.ok) throw new Error(parsed.error);
                    indices = parsed.indices;
                  }
                  const imgs = await renderPdfPagesToPngs(src.bytes, indices, renderScale);
                  setRenderedPngs(imgs);
                  setStatus(`Rendered ${imgs.length} page${imgs.length === 1 ? "" : "s"}.`);
                })
              }
            >
              {busy ? "Rendering..." : "Render PNG Previews"}
            </button>
            {renderedPngs.length > 0 && (
              <div className="tool-png-grid">
                {renderedPngs.map((item) => (
                  <div key={item.page} className="tool-png-card">
                    <img src={item.dataUrl} alt={`PDF page ${item.page}`} />
                    <div className="tool-png-meta">
                      <span className="tabular-val">Page {item.page}</span>
                      <button
                        className="mac-btn tool-btn-sm"
                        type="button"
                        onClick={() =>
                          void runAsync(async () => {
                            await saveNewFile({
                              defaultName: `page-${item.page}.png`,
                              filterName: "PNG Image",
                              ext: "png",
                              base64: dataUrlToBase64(item.dataUrl),
                              successMessage: `Saved page ${item.page} PNG`,
                            });
                          })
                        }
                      >
                        Save PNG
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );

      case "pdf-watermark":
        return (
          <div className="tool-panel">
            {renderPdfSourceControl()}
            <label className="drawer-row stacked">
              <span className="drawer-label">Watermark Text</span>
              <input
                type="text"
                className="tool-input"
                value={watermarkText}
                onChange={(e) => setWatermarkText(e.target.value)}
                placeholder="CONFIDENTIAL"
              />
            </label>
            <label className="drawer-row">
              <span>
                Opacity <strong className="tabular-val">{Math.round(watermarkOpacity * 100)}%</strong>
              </span>
              <input
                type="range"
                min={0.05}
                max={0.6}
                step={0.05}
                value={watermarkOpacity}
                onChange={(e) => setWatermarkOpacity(Number(e.target.value))}
              />
            </label>
            <button
              className="mac-btn primary"
              type="button"
              disabled={busy || (!pdfSourcePath && !hasActivePdf) || !watermarkText.trim()}
              onClick={() =>
                void runAsync(async () => {
                  const src = await loadPdfSourceBytes();
                  const out = await watermarkPdf(src.bytes, watermarkText, watermarkOpacity);
                  await saveNewFile({
                    defaultName: replaceExt(src.name, "watermarked.pdf"),
                    filterName: "PDF",
                    ext: "pdf",
                    base64: uint8ToBase64(out),
                    successMessage: "Saved watermarked PDF",
                  });
                })
              }
            >
              {busy ? "Applying..." : "Watermark & Save As..."}
            </button>
          </div>
        );

      case "pdf-sign":
        return (
          <div className="tool-panel">
            {activeDocKind === "pdf" && onOpenESign && (
              <div className="tool-esign-banner">
                <p>Use the full interactive E-Sign studio with macOS Keychain storage, field placement, and SHA-256 audit trail.</p>
                <button
                  type="button"
                  className="mac-btn primary"
                  onClick={() => {
                    onClose();
                    onOpenESign();
                  }}
                >
                  Open E-Sign PDF Studio
                </button>
              </div>
            )}
            {renderPdfSourceControl()}
            <div className="tool-pill-row">
              <button
                type="button"
                className={`filter-pill ${sigMode === "draw" ? "is-active" : ""}`}
                onClick={() => setSigMode("draw")}
              >
                Draw
              </button>
              <button
                type="button"
                className={`filter-pill ${sigMode === "type" ? "is-active" : ""}`}
                onClick={() => setSigMode("type")}
              >
                Type
              </button>
            </div>
            {sigMode === "draw" ? (
              <div className="tool-sig-wrap">
                <canvas
                  ref={sigCanvasRef}
                  width={480}
                  height={160}
                  className="tool-sig-canvas"
                  onPointerDown={handleSigPointerDown}
                  onPointerMove={handleSigPointerMove}
                  onPointerUp={handleSigPointerUp}
                  onPointerCancel={handleSigPointerUp}
                  aria-label="Signature drawing pad"
                />
                <div className="tool-sig-footer">
                  <span className="drawer-hint">Draw with mouse or trackpad.</span>
                  <button type="button" className="mac-btn tool-btn-sm" onClick={clearSigCanvas}>
                    Clear
                  </button>
                </div>
              </div>
            ) : (
              <label className="drawer-row stacked">
                <span className="drawer-label">Typed Signature</span>
                <input
                  type="text"
                  className="tool-input tool-sig-typed-input"
                  value={sigTyped}
                  onChange={(e) => setSigTyped(e.target.value)}
                  placeholder="Your Name"
                />
              </label>
            )}
            <div className="tool-two-col">
              <label className="drawer-row stacked">
                <span className="drawer-label">Page #</span>
                <input
                  type="number"
                  min={1}
                  className="tool-input"
                  value={sigPageNumber}
                  onChange={(e) => setSigPageNumber(Math.max(1, Number(e.target.value) || 1))}
                />
              </label>
              <label className="drawer-row stacked">
                <span className="drawer-label">Placement</span>
                <select
                  className="mac-select"
                  value={sigPlacement}
                  onChange={(e) =>
                    setSigPlacement(
                      e.target.value as "bottom-right" | "bottom-left" | "bottom-center"
                    )
                  }
                >
                  <option value="bottom-right">Bottom Right</option>
                  <option value="bottom-center">Bottom Center</option>
                  <option value="bottom-left">Bottom Left</option>
                </select>
              </label>
            </div>
            <button
              className="mac-btn primary"
              type="button"
              disabled={busy || (!pdfSourcePath && !hasActivePdf)}
              onClick={() =>
                void runAsync(async () => {
                  const src = await loadPdfSourceBytes();
                  const pngDataUrl = buildSignatureDataUrl();
                  const out = await signPdf(
                    src.bytes,
                    pngDataUrl,
                    Math.max(0, sigPageNumber - 1),
                    sigPlacement
                  );
                  await saveNewFile({
                    defaultName: replaceExt(src.name, "signed.pdf"),
                    filterName: "PDF",
                    ext: "pdf",
                    base64: uint8ToBase64(out),
                    successMessage: "Saved signed PDF",
                  });
                })
              }
            >
              {busy ? "Signing..." : "Sign & Save As..."}
            </button>
          </div>
        );

      case "images-to-pdf":
        return (
          <div className="tool-panel">
            <p className="tool-intro">
              Select PNG or JPEG images. Each image becomes a full-bleed PDF page in a new file.
            </p>
            <button className="mac-btn" type="button" onClick={() => void runAsync(pickImagesForPdf)}>
              Add Images (PNG/JPG)...
            </button>
            {imagesToPdfPaths.length > 0 && (
              <ul className="tool-file-list">
                {imagesToPdfPaths.map((p, idx) => (
                  <li key={`${p}-${idx}`} className="tool-file-item">
                    <span className="tool-file-name" title={p}>
                      {idx + 1}. {fileNameFromPath(p)}
                    </span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Remove ${fileNameFromPath(p)}`}
                      onClick={() => setImagesToPdfPaths((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <TrashIcon size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button
              className="mac-btn primary"
              type="button"
              disabled={busy || imagesToPdfPaths.length === 0}
              onClick={() =>
                void runAsync(async () => {
                  const imgs: Array<{ bytes: Uint8Array; mime: string }> = [];
                  for (const p of imagesToPdfPaths) {
                    const b64 = await readBinaryFile(p);
                    imgs.push({ bytes: base64ToUint8(b64), mime: mimeFromImagePath(p) });
                  }
                  const out = await imagesToPdf(imgs);
                  await saveNewFile({
                    defaultName: "images.pdf",
                    filterName: "PDF",
                    ext: "pdf",
                    base64: uint8ToBase64(out),
                    successMessage: `Created PDF from ${imgs.length} image${imgs.length === 1 ? "" : "s"}`,
                  });
                })
              }
            >
              {busy ? "Creating..." : "Create PDF & Save As..."}
            </button>
          </div>
        );

      case "convert-pandoc":
        return (
          <div className="tool-panel">
            <div className="drawer-label">Built-in Quick Launchers</div>
            <div className="tool-launcher-grid">
              <button
                className="drawer-link-row"
                type="button"
                disabled={!activeDocId}
                onClick={onOpenExportModal}
              >
                <span className="drawer-link-left">
                  <ExportIcon size={13} />
                  <span>MD / DOCX / CSV / XLSX Export...</span>
                </span>
                <ChevronRightIcon size={12} />
              </button>
              <button
                className="drawer-link-row"
                type="button"
                disabled={!activeDocId || !["markdown", "docx", "pptx"].includes(activeDocKind ?? "")}
                onClick={onPrintPdf}
              >
                <span className="drawer-link-left">
                  <FileTextIcon size={13} />
                  <span>MD / DOCX / PPTX to PDF (Print)</span>
                </span>
                <ChevronRightIcon size={12} />
              </button>
              <button
                className="drawer-link-row"
                type="button"
                onClick={() => setActiveTool("csv-json")}
              >
                <span className="drawer-link-left">
                  <FileTextIcon size={13} />
                  <span>CSV &lt;-&gt; JSON Converter</span>
                </span>
                <ChevronRightIcon size={12} />
              </button>
            </div>

            <div className="tool-divider" />
            <div className="drawer-label">Optional External Pandoc</div>
            {pandocVersion ? (
              <div className="tool-badge is-ok">
                <CheckIcon size={12} />
                <span>Detected: {pandocVersion}</span>
              </div>
            ) : (
              <div className="tool-badge is-muted">
                <span>Not installed on PATH (optional external tool, never bundled)</span>
              </div>
            )}
            <p className="drawer-hint">
              Folio never bundles GPL-licensed Pandoc. If you install Pandoc yourself (for example via Homebrew), Folio can run it directly with safe argument passing.
            </p>
            <div className="tool-source-box">
              <div className="tool-source-row">
                <span className="tool-source-name">
                  {pandocInputPath
                    ? fileNameFromPath(pandocInputPath)
                    : activeFilePath
                      ? `${fileNameFromPath(activeFilePath)} (active)`
                      : "No input file"}
                </span>
                <button
                  className="mac-btn tool-btn-sm"
                  type="button"
                  onClick={() =>
                    void runAsync(async () => {
                      const picked = await openDialog({ multiple: false });
                      if (typeof picked === "string" && picked) setPandocInputPath(picked);
                    })
                  }
                >
                  Pick File
                </button>
              </div>
            </div>
            <label className="drawer-row">
              <span>Target Format</span>
              <select
                className="mac-select"
                value={pandocTargetFormat}
                onChange={(e) => setPandocTargetFormat(e.target.value)}
              >
                <option value="docx">DOCX (.docx)</option>
                <option value="gfm">Markdown GFM (.md)</option>
                <option value="html5">HTML5 (.html)</option>
                <option value="plain">Plain Text (.txt)</option>
                <option value="rst">reStructuredText (.rst)</option>
                <option value="epub">EPUB (.epub)</option>
              </select>
            </label>
            <button
              className="mac-btn primary"
              type="button"
              disabled={busy || !pandocVersion || !(pandocInputPath ?? activeFilePath)}
              onClick={() =>
                void runAsync(async () => {
                  const inPath = pandocInputPath ?? activeFilePath;
                  if (!inPath) throw new Error("Select an input file first.");
                  const ext =
                    pandocTargetFormat === "gfm"
                      ? "md"
                      : pandocTargetFormat === "html5"
                        ? "html"
                        : pandocTargetFormat === "plain"
                          ? "txt"
                          : pandocTargetFormat;
                  const outPath = await promptSaveAs({
                    defaultPath: replaceExt(inPath, "converted." + ext),
                    filterName: ext.toUpperCase(),
                    extensions: [ext],
                  });
                  if (!outPath) return;
                  if (outPath === inPath) throw Error("Choose a new output file.");
                  const written = await convertWithPandoc({
                    inputPath: inPath,
                    outputPath: outPath,
                    toFormat: pandocTargetFormat,
                  });
                  setStatus(`Converted with Pandoc: ${fileNameFromPath(written)}`);
                  onNotify("Pandoc conversion complete.");
                })
              }
            >
              {busy ? "Converting..." : "Run External Pandoc..."}
            </button>
          </div>
        );

      case "text-case": {
        const output = convertTextCase(caseInput, caseMode);
        return (
          <div className="tool-panel">
            <label className="drawer-row stacked">
              <span className="drawer-label">Input Text</span>
              <textarea
                className="tool-textarea"
                rows={4}
                value={caseInput}
                onChange={(e) => setCaseInput(e.target.value)}
                placeholder="Paste or type text to convert..."
              />
            </label>
            <div className="tool-pill-row">
              {CASE_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`filter-pill ${caseMode === m.id ? "is-active" : ""}`}
                  onClick={() => setCaseMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <label className="drawer-row stacked">
              <span className="drawer-label">Result</span>
              <textarea className="tool-textarea" rows={4} readOnly value={output} />
            </label>
            <div className="tool-action-row">
              <button
                className="mac-btn primary"
                type="button"
                disabled={!output}
                onClick={() => void copyText(output, "converted text")}
              >
                <CopyIcon size={13} />
                <span>Copy</span>
              </button>
              <button
                className="mac-btn"
                type="button"
                disabled={!output}
                onClick={() =>
                  void runAsync(async () => {
                    await saveNewFile({
                      defaultName: "converted.txt",
                      filterName: "Plain Text",
                      ext: "txt",
                      base64: textToBase64(output),
                      successMessage: "Saved converted text",
                    });
                  })
                }
              >
                Save As .txt
              </button>
            </div>
          </div>
        );
      }

      case "json-format":
        return (
          <div className="tool-panel">
            <label className="drawer-row stacked">
              <span className="drawer-label">JSON Input</span>
              <textarea
                className="tool-textarea is-mono"
                rows={5}
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                placeholder='{"b": 2, "a": 1}'
              />
            </label>
            <div className="tool-inline-controls">
              <div className="tool-pill-row">
                <button
                  type="button"
                  className={`filter-pill ${jsonMode === "pretty" ? "is-active" : ""}`}
                  onClick={() => setJsonMode("pretty")}
                >
                  Pretty
                </button>
                <button
                  type="button"
                  className={`filter-pill ${jsonMode === "minify" ? "is-active" : ""}`}
                  onClick={() => setJsonMode("minify")}
                >
                  Minify
                </button>
              </div>
              <label className="tool-check-label">
                <input
                  type="checkbox"
                  checked={jsonSortKeys}
                  onChange={(e) => setJsonSortKeys(e.target.checked)}
                />
                <span>Sort keys</span>
              </label>
            </div>
            <button
              className="mac-btn primary"
              type="button"
              onClick={() => {
                clearFeedback();
                const res = formatJson(jsonInput, { mode: jsonMode, sortKeys: jsonSortKeys });
                if (!res.ok) {
                  setError(res.error);
                  setJsonOutput("");
                } else {
                  setJsonOutput(res.output);
                  setStatus("Valid JSON.");
                }
              }}
            >
              Format / Validate
            </button>
            {jsonOutput && (
              <>
                <textarea className="tool-textarea is-mono" rows={6} readOnly value={jsonOutput} />
                <div className="tool-action-row">
                  <button
                    className="mac-btn"
                    type="button"
                    onClick={() => void copyText(jsonOutput, "JSON")}
                  >
                    <CopyIcon size={13} />
                    <span>Copy</span>
                  </button>
                  <button
                    className="mac-btn"
                    type="button"
                    onClick={() =>
                      void runAsync(async () => {
                        await saveNewFile({
                          defaultName: "formatted.json",
                          filterName: "JSON",
                          ext: "json",
                          base64: textToBase64(jsonOutput),
                          successMessage: "Saved formatted JSON",
                        });
                      })
                    }
                  >
                    Save As .json
                  </button>
                </div>
              </>
            )}
          </div>
        );

      case "csv-json":
        return (
          <div className="tool-panel">
            <div className="tool-inline-controls">
              <div className="tool-pill-row">
                <button
                  type="button"
                  className={`filter-pill ${csvDirection === "csv-to-json" ? "is-active" : ""}`}
                  onClick={() => setCsvDirection("csv-to-json")}
                >
                  CSV -&gt; JSON
                </button>
                <button
                  type="button"
                  className={`filter-pill ${csvDirection === "json-to-csv" ? "is-active" : ""}`}
                  onClick={() => setCsvDirection("json-to-csv")}
                >
                  JSON -&gt; CSV
                </button>
              </div>
              <select
                className="mac-select"
                aria-label="Delimiter"
                value={csvDelimiter}
                onChange={(e) => setCsvDelimiter(e.target.value as "," | ";" | "\t")}
              >
                <option value=",">Comma (,)</option>
                <option value=";">Semicolon (;)</option>
                <option value={"\t"}>Tab</option>
              </select>
            </div>
            <label className="drawer-row stacked">
              <span className="drawer-label">
                {csvDirection === "csv-to-json" ? "CSV Input" : "JSON Array Input"}
              </span>
              <textarea
                className="tool-textarea is-mono"
                rows={5}
                value={csvInput}
                onChange={(e) => setCsvInput(e.target.value)}
                placeholder={
                  csvDirection === "csv-to-json"
                    ? "name,role\nAda,Engineer"
                    : '[{"name":"Ada","role":"Engineer"}]'
                }
              />
            </label>
            <button
              className="mac-btn primary"
              type="button"
              onClick={() => {
                clearFeedback();
                const res =
                  csvDirection === "csv-to-json"
                    ? csvToJson(csvInput, csvDelimiter)
                    : jsonToCsv(csvInput, csvDelimiter);
                if (!res.ok) {
                  setError(res.error);
                  setCsvOutput("");
                } else {
                  setCsvOutput(res.output);
                  setStatus(`Converted ${res.rows} row${res.rows === 1 ? "" : "s"}.`);
                }
              }}
            >
              Convert
            </button>
            {csvOutput && (
              <>
                <textarea className="tool-textarea is-mono" rows={6} readOnly value={csvOutput} />
                <div className="tool-action-row">
                  <button
                    className="mac-btn"
                    type="button"
                    onClick={() =>
                      void copyText(
                        csvOutput,
                        csvDirection === "csv-to-json" ? "JSON" : "CSV"
                      )
                    }
                  >
                    <CopyIcon size={13} />
                    <span>Copy</span>
                  </button>
                  <button
                    className="mac-btn"
                    type="button"
                    onClick={() =>
                      void runAsync(async () => {
                        const isJson = csvDirection === "csv-to-json";
                        await saveNewFile({
                          defaultName: isJson ? "converted.json" : "converted.csv",
                          filterName: isJson ? "JSON" : "CSV",
                          ext: isJson ? "json" : "csv",
                          base64: textToBase64(csvOutput),
                          successMessage: `Saved ${isJson ? "JSON" : "CSV"} file`,
                        });
                      })
                    }
                  >
                    Save As .{csvDirection === "csv-to-json" ? "json" : "csv"}
                  </button>
                </div>
              </>
            )}
          </div>
        );

      case "image-convert":
        return (
          <div className="tool-panel">
            <div className="tool-source-box">
              <div className="tool-source-label">Source Image</div>
              <div className="tool-source-row">
                <span className="tool-source-name">
                  {imgSourcePath
                    ? `${fileNameFromPath(imgSourcePath)} (${formatBytes(imgSourceBytes)})`
                    : "No image loaded"}
                </span>
                <button
                  className="mac-btn tool-btn-sm"
                  type="button"
                  onClick={() =>
                    void runAsync(async () => {
                      const picked = await openDialog({
                        multiple: false,
                        filters: [
                          {
                            name: "Images",
                            extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"],
                          },
                        ],
                      });
                      if (typeof picked !== "string" || !picked) return;
                      const b64 = await readBinaryFile(picked);
                      const bytes = base64ToUint8(b64);
                      const mime = mimeFromImagePath(picked);
                      setImgSourcePath(picked);
                      setImgSourceBytes(bytes.byteLength);
                      setImgSourceDataUrl(`data:${mime};base64,${b64}`);
                      setImgResult(null);
                    })
                  }
                >
                  Pick Image
                </button>
              </div>
            </div>
            <div className="tool-two-col">
              <label className="drawer-row stacked">
                <span className="drawer-label">Width (px)</span>
                <input
                  type="number"
                  min={1}
                  max={8192}
                  className="tool-input"
                  value={imgWidth}
                  onChange={(e) => setImgWidth(e.target.value)}
                  placeholder="Auto"
                />
              </label>
              <label className="drawer-row stacked">
                <span className="drawer-label">Height (px)</span>
                <input
                  type="number"
                  min={1}
                  max={8192}
                  className="tool-input"
                  value={imgHeight}
                  onChange={(e) => setImgHeight(e.target.value)}
                  placeholder="Auto"
                />
              </label>
            </div>
            <label className="tool-check-label">
              <input
                type="checkbox"
                checked={imgLockAspect}
                onChange={(e) => setImgLockAspect(e.target.checked)}
              />
              <span>Lock aspect ratio</span>
            </label>
            <label className="drawer-row">
              <span>Format</span>
              <select
                className="mac-select"
                value={imgFormat}
                onChange={(e) =>
                  setImgFormat(e.target.value as "image/png" | "image/jpeg" | "image/webp")
                }
              >
                {supportsWebp && <option value="image/webp">WebP</option>}
                <option value="image/jpeg">JPEG</option>
                <option value="image/png">PNG</option>
              </select>
            </label>
            {imgFormat !== "image/png" && (
              <label className="drawer-row">
                <span>
                  Quality <strong className="tabular-val">{Math.round(imgQuality * 100)}%</strong>
                </span>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={imgQuality}
                  onChange={(e) => setImgQuality(Number(e.target.value))}
                />
              </label>
            )}
            <button
              className="mac-btn primary"
              type="button"
              disabled={busy || !imgSourceDataUrl}
              onClick={() =>
                void runAsync(async () => {
                  if (!imgSourceDataUrl) return;
                  const result = await processImageDataUrl(imgSourceDataUrl, {
                    width: imgWidth.trim() ? Number(imgWidth) : undefined,
                    height: imgHeight.trim() ? Number(imgHeight) : undefined,
                    lockAspect: imgLockAspect,
                    format: imgFormat,
                    quality: imgQuality,
                  });
                  setImgResult(result);
                  setStatus("Image processed. Ready to Save As.");
                })
              }
            >
              {busy ? "Processing..." : "Process Image"}
            </button>
            {imgResult && (
              <div className="tool-img-result">
                <img src={imgResult.dataUrl} alt="Processed preview" />
                <div className="tool-metric-bar">
                  <span>
                    Before: <strong className="tabular-val">{formatBytes(imgSourceBytes)}</strong>
                  </span>
                  <span>
                    After: <strong className="tabular-val">{formatBytes(imgResult.bytes)}</strong>
                  </span>
                </div>
                <div className="drawer-hint tabular-val">
                  Output: {imgResult.width} x {imgResult.height} px
                </div>
                <button
                  className="mac-btn primary"
                  type="button"
                  onClick={() =>
                    void runAsync(async () => {
                      const ext = extForImageMime(imgResult.format);
                      await saveNewFile({
                        defaultName: replaceExt(imgSourcePath ?? "image", "converted." + ext),
                        filterName: ext.toUpperCase(),
                        ext,
                        base64: dataUrlToBase64(imgResult.dataUrl),
                        successMessage: "Saved converted image",
                      });
                    })
                  }
                >
                  Save As .{extForImageMime(imgResult.format)}
                </button>
              </div>
            )}
          </div>
        );

      default:
        return null;
    }
  };

  return (
    <>
      <div
        className={`drawer-scrim ${open ? "is-open" : ""}`}
        aria-hidden="true"
        onClick={onClose}
      />
      <aside
        className={`side-drawer tools-drawer ${open ? "is-open" : ""}`}
        aria-label="Document Tools"
        aria-hidden={!open}
        inert={!open}
      >
        <div className="drawer-header">
          <div className="tools-drawer-title">
            {activeToolDef ? (
              <button
                type="button"
                className="icon-btn"
                ref={backRef}
                aria-label="Back to tools list"
                title="All tools"
                onClick={() => {
                  clearFeedback();
                  setActiveTool(null);
                }}
              >
                <ChevronLeftIcon size={14} />
              </button>
            ) : null}
            <strong>{activeToolDef ? activeToolDef.name : "Document Tools"}</strong>
          </div>
          <button
            className="icon-btn"
            type="button"
            onClick={onClose}
            aria-label="Close document tools"
            title="Close (Esc)"
          >
            <CloseIcon size={13} />
          </button>
        </div>

        <div className="drawer-body tools-drawer-body">
          {!activeToolDef ? (
            <>
              <div className="tools-filter-controls">
                <div className="export-filter-input-wrap">
                  <SearchIcon size={13} />
                  <input
                    ref={searchRef}
                    type="text"
                    className="export-filter-input"
                    aria-label="Filter tools"
                    placeholder="Filter tools..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  {query && (
                    <button
                      type="button"
                      className="sidebar-filter-clear"
                      aria-label="Clear tools filter"
                      onClick={() => setQuery("")}
                    >
                      <CloseIcon size={11} />
                    </button>
                  )}
                </div>

                <div className="tool-pill-row" role="group" aria-label="Tool category filter">
                  {CATEGORY_FILTERS.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      aria-pressed={category === cat}
                      className={`filter-pill ${category === cat ? "is-active" : ""}`}
                      onClick={() => setCategory(cat)}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                <label className="drawer-row">
                  <span className="drawer-label">Sort</span>
                  <select
                    className="mac-select"
                    aria-label="Sort tools"
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as ToolSortMode)}
                  >
                    <option value="recommended">Recommended</option>
                    <option value="name">Name</option>
                    <option value="category">Category</option>
                  </select>
                </label>
              </div>

              {filteredTools.length === 0 ? (
                <div className="tools-catalog">
                  <div className="palette-empty">
                    No tools match &quot;{query.trim()}&quot;.
                  </div>
                </div>
              ) : (
                <AnimatedList className="tools-catalog" staggerMs={18}>
                  {filteredTools.map((tool) => (
                    <button
                      key={tool.id}
                      type="button"
                      className="tool-card"
                      onClick={() => setActiveTool(tool.id)}
                    >
                      <span className="tool-card-top">
                        <span className="tool-card-name">{tool.name}</span>
                        <span className={`tool-cat-chip cat-${tool.category.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
                          {tool.category}
                        </span>
                      </span>
                      <span className="tool-card-desc">{tool.description}</span>
                    </button>
                  ))}
                </AnimatedList>
              )}

              <div className="tools-footer-note">
                <ImageIcon size={12} />
                <span>All tools save to a new file. Originals are never overwritten.</span>
              </div>
            </>
          ) : (
            <>
              <p className="drawer-hint">{activeToolDef.description}</p>
              {renderToolWorkspace()}
              {error && (
                <div className="viewer-inline-error tool-feedback" role="alert">
                  {error}
                </div>
              )}
              {status && (
                <div className="export-success-banner tool-feedback" role="status">
                  <CheckIcon size={13} />
                  <span>{status}</span>
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </>
  );
}
