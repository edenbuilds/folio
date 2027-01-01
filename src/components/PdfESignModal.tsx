import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import * as pdfjsLib from "pdfjs-dist";
import {
  applyESignAndAuditTrail,
  createESignFieldId,
  deriveInitials,
  ESIGN_FIELD_LABELS,
  ESIGN_LEGAL_NOTICE,
  type ESignField,
  type ESignFieldType,
  type ESignMode,
} from "../lib/pdfESign";
import { formatError, uint8ToBase64 } from "../lib/format";
import {
  esignKeychainDelete,
  esignKeychainGet,
  esignKeychainSet,
  promptSaveAs,
  writeBinaryFile,
} from "../lib/ipc";
import { Stepper, type StepItem } from "./FolioMotionKit";
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  PenIcon,
  SignatureIcon,
  SquareCheckIcon,
  TrashIcon,
  TypeIcon,
} from "./Icons";

type SigInputTab = "draw" | "type" | "upload";

interface Props {
  open: boolean;
  fileName: string;
  filePath?: string | null;
  loadPdfBytes: () => Promise<Uint8Array>;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

const DEFAULT_FIELD_SIZE: Record<ESignFieldType, { w: number; h: number }> = {
  signature: { w: 0.26, h: 0.08 },
  initials: { w: 0.1, h: 0.055 },
  date: { w: 0.18, h: 0.042 },
  text: { w: 0.24, h: 0.042 },
  checkbox: { w: 0.04, h: 0.04 },
  "request-placeholder": { w: 0.26, h: 0.08 },
};

function renderTypedSignaturePng(text: string, color: string): string {
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 140;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = color;
  ctx.font = 'italic 600 58px "Brush Script MT", "Snell Roundhand", "Zapfino", Georgia, serif';
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(text.trim() || "Signature", canvas.width / 2, canvas.height / 2 + 4);
  return canvas.toDataURL("image/png");
}

function defaultSignedPath(fileName: string, filePath?: string | null, mode?: ESignMode): string {
  const suffix = mode === "prepare-request" ? "-request.pdf" : "-signed.pdf";
  const base = filePath ? filePath.replace(/\.pdf$/i, "") : fileName.replace(/\.pdf$/i, "");
  return `${base || "document"}${suffix}`;
}

export function PdfESignModal({
  open,
  fileName,
  filePath,
  loadPdfBytes,
  onClose,
  onSuccess,
}: Props) {
  const [mode, setMode] = useState<ESignMode>("fill-and-sign");
  const [sigTab, setSigTab] = useState<SigInputTab>("draw");
  const [signerName, setSignerName] = useState("");
  const [signerEmail, setSignerEmail] = useState("");
  const [typedSig, setTypedSig] = useState("");
  const [sigColor, setSigColor] = useState("#17161B");
  const [signatureDataUrl, setSignatureDataUrl] = useState<string | null>(null);
  const [savedInKeychain, setSavedInKeychain] = useState(false);

  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const [activeFieldType, setActiveFieldType] = useState<ESignFieldType>("signature");
  const [fields, setFields] = useState<ESignField[]>([]);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState(0);

  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewWrapRef = useRef<HTMLDivElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const isDrawingRef = useRef(false);
  const draggingFieldRef = useRef<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  // Load saved signature from macOS Keychain (never localStorage) and load PDF bytes.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    setStatus(null);
    setLoadingPdf(true);

    void esignKeychainGet()
      .then((data) => {
        if (cancelled) return;
        if (data) {
          setSignatureDataUrl(data);
          setSavedInKeychain(true);
        } else {
          setSavedInKeychain(false);
        }
      })
      .catch(() => {
        if (!cancelled) setSavedInKeychain(false);
      });

    void loadPdfBytes()
      .then(async (bytes) => {
        if (cancelled) return;
        setPdfBytes(bytes);
        const task = pdfjsLib.getDocument({ data: bytes.slice() });
        const doc = await task.promise;
        if (cancelled) {
          void doc.destroy();
          return;
        }
        if (pdfDocRef.current) void pdfDocRef.current.destroy();
        pdfDocRef.current = doc;
        setPageCount(doc.numPages);
        setPageNum(1);
        setLoadingPdf(false);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(formatError(err));
          setLoadingPdf(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, loadPdfBytes]);

  useEffect(() => {
    if (!open && pdfDocRef.current) {
      void pdfDocRef.current.destroy();
      pdfDocRef.current = null;
    }
  }, [open]);

  // Render active page preview canvas.
  useEffect(() => {
    if (!open || !pdfDocRef.current || !previewCanvasRef.current || pageNum < 1) return;
    const doc = pdfDocRef.current;
    const canvas = previewCanvasRef.current;
    let cancelled = false;
    let renderTask: pdfjsLib.RenderTask | null = null;
    void doc.getPage(pageNum).then((page) => {
      if (cancelled) return;
      const base = page.getViewport({ scale: 1 });
      const targetW = 540;
      const viewport = page.getViewport({ scale: targetW / base.width });
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(viewport.width * dpr);
      canvas.height = Math.round(viewport.height * dpr);
      canvas.style.width = `${Math.round(viewport.width)}px`;
      canvas.style.height = `${Math.round(viewport.height)}px`;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      renderTask = page.render({
        canvas,
        canvasContext: ctx,
        viewport,
        transform: [dpr, 0, 0, dpr, 0, 0],
      });
      return renderTask.promise;
    }).catch(() => {});
    return () => {
      cancelled = true;
      renderTask?.cancel();
    };
  }, [open, pageNum, pageCount]);

  useEffect(() => {
    if (mode === "prepare-request") {
      setActiveFieldType("request-placeholder");
    } else if (activeFieldType === "request-placeholder") {
      setActiveFieldType("signature");
    }
  }, [mode, activeFieldType]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const clearDrawCanvas = () => {
    const c = drawCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    ctx?.clearRect(0, 0, c.width, c.height);
  };

  const handleDrawPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const c = drawCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const rect = c.getBoundingClientRect();
    isDrawingRef.current = true;
    c.setPointerCapture(e.pointerId);
    ctx.strokeStyle = sigColor;
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(
      ((e.clientX - rect.left) / rect.width) * c.width,
      ((e.clientY - rect.top) / rect.height) * c.height
    );
  };

  const handleDrawPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const c = drawCanvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const rect = c.getBoundingClientRect();
    ctx.lineTo(
      ((e.clientX - rect.left) / rect.width) * c.width,
      ((e.clientY - rect.top) / rect.height) * c.height
    );
    ctx.stroke();
  };

  const handleDrawPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    e.currentTarget.releasePointerCapture(e.pointerId);
    const c = drawCanvasRef.current;
    if (c) setSignatureDataUrl(c.toDataURL("image/png"));
  };

  const handleUploadSignature = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setSignatureDataUrl(reader.result);
        setStatus("Loaded signature image.");
      }
    };
    reader.readAsDataURL(file);
  };

  const applyTypedSignature = () => {
    const url = renderTypedSignaturePng(typedSig || signerName, sigColor);
    if (url) {
      setSignatureDataUrl(url);
      setStatus("Generated typed signature.");
    }
  };

  const handleSaveToKeychain = async () => {
    if (!signatureDataUrl) {
      setError("Draw, type, or upload a signature first.");
      return;
    }
    setError(null);
    try {
      await esignKeychainSet(signatureDataUrl);
      setSavedInKeychain(true);
      setStatus("Saved signature securely in macOS Keychain.");
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handleDeleteFromKeychain = async () => {
    setError(null);
    try {
      await esignKeychainDelete();
      setSavedInKeychain(false);
      setSignatureDataUrl(null);
      clearDrawCanvas();
      setStatus("Deleted saved signature from macOS Keychain.");
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handlePreviewClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement).closest(".esign-placed-field")) return;
      const wrap = previewWrapRef.current;
      if (!wrap || !pageCount) return;
      const rect = wrap.getBoundingClientRect();
      const size = DEFAULT_FIELD_SIZE[activeFieldType];
      const relX = (e.clientX - rect.left) / rect.width;
      const relY = (e.clientY - rect.top) / rect.height;
      const x = Math.max(0, Math.min(1 - size.w, relX - size.w / 2));
      const y = Math.max(0, Math.min(1 - size.h, relY - size.h / 2));

      const id = createESignFieldId();
      const next: ESignField = {
        id,
        type: activeFieldType,
        page: pageNum,
        x,
        y,
        width: size.w,
        height: size.h,
        label:
          activeFieldType === "request-placeholder"
            ? "Signature Needed"
            : ESIGN_FIELD_LABELS[activeFieldType],
        value:
          activeFieldType === "date"
            ? new Date().toISOString().slice(0, 10)
            : activeFieldType === "initials"
              ? deriveInitials(signerName)
              : activeFieldType === "text"
                ? ""
                : undefined,
        checked: activeFieldType === "checkbox" ? true : undefined,
      };
      setFields((prev) => [...prev, next]);
      setSelectedFieldId(id);
      setActiveStep(1);
    },
    [activeFieldType, pageCount, pageNum, signerName]
  );

  const handleFieldPointerDown = (
    e: ReactPointerEvent<HTMLDivElement>,
    field: ESignField
  ) => {
    e.stopPropagation();
    setSelectedFieldId(field.id);
    const wrap = previewWrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const pointerX = (e.clientX - rect.left) / rect.width;
    const pointerY = (e.clientY - rect.top) / rect.height;
    draggingFieldRef.current = {
      id: field.id,
      offsetX: pointerX - field.x,
      offsetY: pointerY - field.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleFieldPointerMove = (
    e: ReactPointerEvent<HTMLDivElement>,
    field: ESignField
  ) => {
    const drag = draggingFieldRef.current;
    if (!drag || drag.id !== field.id) return;
    const wrap = previewWrapRef.current;
    if (!wrap) return;
    const rect = wrap.getBoundingClientRect();
    const nextX = Math.max(0, Math.min(1 - field.width, (e.clientX - rect.left) / rect.width - drag.offsetX));
    const nextY = Math.max(0, Math.min(1 - field.height, (e.clientY - rect.top) / rect.height - drag.offsetY));
    setFields((prev) =>
      prev.map((f) => (f.id === field.id ? { ...f, x: nextX, y: nextY } : f))
    );
  };

  const handleFieldPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingFieldRef.current) {
      draggingFieldRef.current = null;
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const updateSelectedField = (patch: Partial<ESignField>) => {
    if (!selectedFieldId) return;
    setFields((prev) =>
      prev.map((f) => (f.id === selectedFieldId ? { ...f, ...patch } : f))
    );
  };

  const removeField = (id: string) => {
    setFields((prev) => prev.filter((f) => f.id !== id));
    setSelectedFieldId((prev) => (prev === id ? null : prev));
  };

  const handleExport = async () => {
    if (!pdfBytes) {
      setError("PDF is still loading.");
      return;
    }
    if (fields.length === 0) {
      setError("Click on the page preview to place at least one field.");
      return;
    }
    if (mode === "fill-and-sign" && !signerName.trim()) {
      setError("Enter a signer name for the audit trail.");
      return;
    }
    setExporting(true);
    setError(null);
    try {
      const result = await applyESignAndAuditTrail({
        pdfBytes,
        fileName,
        signerName: signerName.trim(),
        signerEmail: signerEmail.trim() || undefined,
        mode,
        fields,
        signatureImageDataUrl: signatureDataUrl,
      });
      const savePath = await promptSaveAs({
        defaultPath: defaultSignedPath(fileName, filePath, mode),
        filterName: "PDF Document",
        extensions: ["pdf"],
      });
      if (!savePath) {
        setExporting(false);
        return;
      }
      await writeBinaryFile(savePath, uint8ToBase64(result.bytes), false);
      const shortDigest = result.sha256.slice(0, 12);
      onSuccess(
        mode === "fill-and-sign"
          ? `Exported signed PDF with audit trail (SHA-256 ${shortDigest}...).`
          : `Exported PDF with ${result.fieldCount} signature request placeholder(s).`
      );
      onClose();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setExporting(false);
    }
  };

  if (!open) return null;

  const pageFields = fields.filter((f) => f.page === pageNum);
  const selectedField = fields.find((f) => f.id === selectedFieldId) ?? null;

  const fieldButtons: Array<{ type: ESignFieldType; label: string; icon: React.ReactNode }> =
    mode === "fill-and-sign"
      ? [
          { type: "signature", label: "Signature", icon: <SignatureIcon size={13} /> },
          { type: "initials", label: "Initials", icon: <PenIcon size={13} /> },
          { type: "date", label: "Date", icon: <CalendarIcon size={13} /> },
          { type: "text", label: "Text", icon: <TypeIcon size={13} /> },
          { type: "checkbox", label: "Checkbox", icon: <SquareCheckIcon size={13} /> },
        ]
      : [
          { type: "request-placeholder", label: "Signature Box", icon: <SignatureIcon size={13} /> },
          { type: "initials", label: "Initials Box", icon: <PenIcon size={13} /> },
          { type: "date", label: "Date Box", icon: <CalendarIcon size={13} /> },
          { type: "text", label: "Text Box", icon: <TypeIcon size={13} /> },
        ];

  return (
    <div className="modal-backdrop esign-backdrop" role="dialog" aria-modal="true" aria-label="PDF E-Sign">
      <div className="modal-card esign-modal">
        <div className="esign-header">
          <div className="esign-header-left">
            <SignatureIcon size={16} />
            <div>
              <h2>E-Sign PDF</h2>
              <p>{fileName}</p>
            </div>
          </div>

          <div className="segmented-toggle" role="group" aria-label="Signing mode">
            <div className="seg-track seg-track-2">
              <span
                className="seg-thumb"
                aria-hidden="true"
                style={{ transform: `translateX(${mode === "fill-and-sign" ? 0 : 100}%)` }}
              />
              <button
                type="button"
                className={`segmented-btn ${mode === "fill-and-sign" ? "active" : ""}`}
                onClick={() => setMode("fill-and-sign")}
              >
                Fill &amp; Sign
              </button>
              <button
                type="button"
                className={`segmented-btn ${mode === "prepare-request" ? "active" : ""}`}
                onClick={() => setMode("prepare-request")}
              >
                Prepare Request
              </button>
            </div>
          </div>

          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close E-Sign modal">
            <CloseIcon size={13} />
          </button>
        </div>

        <Stepper
          ariaLabel="E-Sign workflow steps"
          activeIndex={activeStep}
          onStepChange={setActiveStep}
          compact
          steps={
            [
              {
                id: "signature",
                label: "1. Signature",
                description: mode === "fill-and-sign" ? "Draw, type, or upload" : "Request mode",
              },
              {
                id: "fields",
                label: "2. Place Fields",
                description: "Click preview page",
              },
              {
                id: "review",
                label: "3. Review & Export",
                description: "SHA-256 audit trail",
              },
            ] as StepItem[]
          }
        />

        <div className="esign-body">
          <div className="esign-sidebar">
            {mode === "fill-and-sign" && (
              <>
                <div className="esign-section">
                  <div className="drawer-label">Signer</div>
                  <input
                    className="mac-search full"
                    type="text"
                    placeholder="Full name (required)"
                    value={signerName}
                    onChange={(e) => setSignerName(e.target.value)}
                  />
                  <input
                    className="mac-search full"
                    type="email"
                    placeholder="Email (optional)"
                    value={signerEmail}
                    onChange={(e) => setSignerEmail(e.target.value)}
                  />
                </div>

                <div className="esign-section">
                  <div className="esign-sig-head">
                    <span className="drawer-label">Signature</span>
                    {savedInKeychain && <span className="esign-keychain-pill">Keychain</span>}
                  </div>
                  <div className="esign-tabs" role="tablist">
                    {(["draw", "type", "upload"] as SigInputTab[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        role="tab"
                        aria-selected={sigTab === t}
                        className={`esign-tab-btn ${sigTab === t ? "is-active" : ""}`}
                        onClick={() => setSigTab(t)}
                      >
                        {t === "draw" ? "Draw" : t === "type" ? "Type" : "Upload"}
                      </button>
                    ))}
                  </div>

                  {sigTab === "draw" && (
                    <div className="esign-pad-wrap">
                      <canvas
                        ref={drawCanvasRef}
                        width={360}
                        height={110}
                        className="esign-draw-canvas"
                        onPointerDown={handleDrawPointerDown}
                        onPointerMove={handleDrawPointerMove}
                        onPointerUp={handleDrawPointerUp}
                        onPointerCancel={handleDrawPointerUp}
                      />
                      <div className="esign-pad-controls">
                        <div className="swatch-row">
                          {["#17161B", "#3760F9"].map((c) => (
                            <button
                              key={c}
                              type="button"
                              className={`color-dot ${sigColor === c ? "active" : ""}`}
                              style={{ background: c }}
                              onClick={() => setSigColor(c)}
                              title={`Ink ${c}`}
                            />
                          ))}
                        </div>
                        <button type="button" className="mac-btn pill-tool" onClick={clearDrawCanvas}>
                          Clear
                        </button>
                      </div>
                    </div>
                  )}

                  {sigTab === "type" && (
                    <div className="esign-type-wrap">
                      <input
                        className="mac-search full"
                        type="text"
                        placeholder="Type signature name..."
                        value={typedSig}
                        onChange={(e) => setTypedSig(e.target.value)}
                      />
                      <div className="esign-type-preview" style={{ color: sigColor }}>
                        {typedSig || signerName || "Signature"}
                      </div>
                      <button type="button" className="mac-btn pill-tool" onClick={applyTypedSignature}>
                        Use Typed Signature
                      </button>
                    </div>
                  )}

                  {sigTab === "upload" && (
                    <div className="esign-upload-wrap">
                      <button
                        type="button"
                        className="mac-btn pill-tool"
                        onClick={() => uploadInputRef.current?.click()}
                      >
                        Choose PNG / JPG...
                      </button>
                      <input
                        ref={uploadInputRef}
                        type="file"
                        accept="image/png,image/jpeg"
                        hidden
                        onChange={handleUploadSignature}
                      />
                    </div>
                  )}

                  {signatureDataUrl && (
                    <div className="esign-sig-preview">
                      <img src={signatureDataUrl} alt="Active signature preview" />
                    </div>
                  )}

                  <div className="esign-keychain-actions">
                    <button
                      type="button"
                      className="mac-btn pill-tool"
                      disabled={!signatureDataUrl}
                      onClick={() => void handleSaveToKeychain()}
                    >
                      Save to Keychain
                    </button>
                    {savedInKeychain && (
                      <button
                        type="button"
                        className="mac-btn pill-tool"
                        onClick={() => void handleDeleteFromKeychain()}
                      >
                        Delete Saved
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}

            <div className="esign-section">
              <div className="drawer-label">Place Field (click page)</div>
              <div className="esign-field-palette">
                {fieldButtons.map((btn) => (
                  <button
                    key={btn.type}
                    type="button"
                    className={`esign-field-btn ${activeFieldType === btn.type ? "is-active" : ""}`}
                    onClick={() => setActiveFieldType(btn.type)}
                  >
                    {btn.icon}
                    <span>{btn.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {selectedField && (
              <div className="esign-section esign-selected-box">
                <div className="esign-sig-head">
                  <span className="drawer-label">Selected: {ESIGN_FIELD_LABELS[selectedField.type]}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => removeField(selectedField.id)}
                    aria-label="Remove selected field"
                    title="Remove field"
                  >
                    <TrashIcon size={12} />
                  </button>
                </div>
                {mode === "prepare-request" || selectedField.type === "request-placeholder" ? (
                  <input
                    className="mac-search full"
                    type="text"
                    placeholder="Placeholder label"
                    value={selectedField.label ?? ""}
                    onChange={(e) => updateSelectedField({ label: e.target.value })}
                  />
                ) : selectedField.type === "checkbox" ? (
                  <label className="esign-check-row">
                    <input
                      type="checkbox"
                      checked={selectedField.checked !== false}
                      onChange={(e) => updateSelectedField({ checked: e.target.checked })}
                    />
                    <span>Checked</span>
                  </label>
                ) : selectedField.type !== "signature" ? (
                  <input
                    className="mac-search full"
                    type="text"
                    placeholder={selectedField.type === "date" ? "YYYY-MM-DD" : "Field text"}
                    value={selectedField.value ?? ""}
                    onChange={(e) => updateSelectedField({ value: e.target.value })}
                  />
                ) : null}
              </div>
            )}
          </div>

          <div className={`esign-stage ${activeStep === 1 ? "is-step-focus" : ""}`}>
            {activeStep === 2 && (
              <div className="esign-review-banner" role="status">
                <span>
                  Ready to export{" "}
                  <strong>{fields.length}</strong> field{fields.length === 1 ? "" : "s"}
                  {mode === "fill-and-sign" && signerName.trim()
                    ? ` signed by ${signerName.trim()}`
                    : ""}{" "}
                  with local SHA-256 audit trail.
                </span>
                <button
                  type="button"
                  className="mac-btn primary"
                  disabled={exporting || loadingPdf || fields.length === 0}
                  onClick={() => void handleExport()}
                >
                  {exporting ? "Exporting..." : "Export Now"}
                </button>
              </div>
            )}
            <div className="esign-page-bar">
              <button
                type="button"
                className="icon-btn"
                disabled={pageNum <= 1}
                onClick={() => setPageNum((p) => p - 1)}
                aria-label="Previous page"
              >
                <ChevronLeftIcon size={13} />
              </button>
              <span>Page {pageNum} of {pageCount || 1}</span>
              <button
                type="button"
                className="icon-btn"
                disabled={pageNum >= pageCount}
                onClick={() => setPageNum((p) => p + 1)}
                aria-label="Next page"
              >
                <ChevronRightIcon size={13} />
              </button>
              <span className="esign-field-count">{fields.length} field{fields.length === 1 ? "" : "s"} placed</span>
            </div>

            <div className="esign-canvas-scroll">
              {loadingPdf ? (
                <div className="esign-loading">Loading PDF preview...</div>
              ) : (
                <div
                  ref={previewWrapRef}
                  className="esign-preview-wrap"
                  onClick={handlePreviewClick}
                >
                  <canvas ref={previewCanvasRef} className="esign-preview-canvas" />
                  {pageFields.map((field) => (
                    <div
                      key={field.id}
                      className={`esign-placed-field is-${field.type} ${selectedFieldId === field.id ? "is-selected" : ""}`}
                      style={{
                        left: `${field.x * 100}%`,
                        top: `${field.y * 100}%`,
                        width: `${field.width * 100}%`,
                        height: `${field.height * 100}%`,
                      }}
                      onPointerDown={(e) => handleFieldPointerDown(e, field)}
                      onPointerMove={(e) => handleFieldPointerMove(e, field)}
                      onPointerUp={handleFieldPointerUp}
                      onPointerCancel={handleFieldPointerUp}
                    >
                      {field.type === "signature" && mode === "fill-and-sign" && signatureDataUrl ? (
                        <img src={signatureDataUrl} alt="" draggable={false} />
                      ) : field.type === "checkbox" && mode === "fill-and-sign" ? (
                        <span>{field.checked !== false ? "X" : ""}</span>
                      ) : (
                        <span>
                          {mode === "prepare-request"
                            ? field.label || ESIGN_FIELD_LABELS[field.type]
                            : field.value || field.label || ESIGN_FIELD_LABELS[field.type]}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="esign-footer">
          <div className="esign-legal-notice">
            {error ? (
              <span className="esign-error">{error}</span>
            ) : status ? (
              <span>{status}</span>
            ) : (
              <span>{ESIGN_LEGAL_NOTICE}</span>
            )}
          </div>
          <div className="esign-footer-actions">
            <button type="button" className="mac-btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="mac-btn primary"
              disabled={exporting || loadingPdf || fields.length === 0}
              onClick={() => void handleExport()}
            >
              {exporting
                ? "Exporting..."
                : mode === "fill-and-sign"
                  ? "Export Signed PDF"
                  : "Export Request PDF"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
