import { useEffect, useMemo, useState } from "react";
import { copyTextToClipboard } from "../lib/clipboard";
import { buildLocalSummary } from "../lib/fileSummary";
import { fileBadgeFromDocKind, formatBytes, formatError } from "../lib/format";
import { getFileInfo, inspectPdf, revealInFinder } from "../lib/ipc";
import type { FileInfo, OpenDocumentResponse, PdfInspectionReport } from "../types/document";
import {
  ChatIcon,
  CloseIcon,
  CopyIcon,
  FileKindIcon,
  PinIcon,
  PlusIcon,
  RevealIcon,
  TagIcon,
} from "./Icons";

export interface FileInfoContentProps {
  active: boolean;
  doc: OpenDocumentResponse | null;
  filePath: string | null;
  pdfPageCount?: number;
  pinned: boolean;
  tags: string[];
  aiModelEnabled: boolean;
  experimentalFeatures?: boolean;
  onTogglePin: () => void;
  onAddTag: (tag: string) => void;
  onRemoveTag: (tag: string) => void;
  onSummarizeWithAi: (prompt: string) => void;
  onNotify: (msg: string) => void;
}

interface Props extends Omit<FileInfoContentProps, "active"> {
  open: boolean;
  onClose: () => void;
}

function formatTimestamp(ms: number | null): string {
  if (!ms) return "Unknown";
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleString();
  }
}

export function FileInfoContent({
  active,
  doc,
  filePath,
  pdfPageCount,
  pinned,
  tags,
  aiModelEnabled,
  experimentalFeatures = false,
  onTogglePin,
  onAddTag,
  onRemoveTag,
  onSummarizeWithAi,
  onNotify,
}: FileInfoContentProps) {
  const [fileInfo, setFileInfo] = useState<FileInfo | null>(null);
  const [infoLoading, setInfoLoading] = useState(false);
  const [pdfReport, setPdfReport] = useState<PdfInspectionReport | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [tagDraft, setTagDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active || !filePath) {
      setFileInfo(null);
      return;
    }
    let mounted = true;
    setInfoLoading(true);
    setError(null);
    void getFileInfo(filePath)
      .then((info) => {
        if (mounted) setFileInfo(info);
      })
      .catch((err) => {
        if (mounted) setError(formatError(err));
      })
      .finally(() => {
        if (mounted) setInfoLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [active, filePath]);

  useEffect(() => {
    if (!active || !filePath || doc?.metadata.kind !== "pdf") {
      setPdfReport(null);
      return;
    }
    let mounted = true;
    setPdfLoading(true);
    void inspectPdf(filePath)
      .then((report) => {
        if (mounted) setPdfReport(report);
      })
      .catch(() => {
        if (mounted) setPdfReport(null);
      })
      .finally(() => {
        if (mounted) setPdfLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [active, filePath, doc?.metadata.kind]);

  const summary = useMemo(
    () =>
      buildLocalSummary(doc, {
        pdfPageCount: pdfReport?.pageCount ?? pdfPageCount,
        pdfClassification: pdfReport?.classification,
        pdfTableCount: pdfReport?.tables.length,
        pdfText: pdfReport?.markdown,
      }),
    [doc, pdfPageCount, pdfReport]
  );

  const badge = doc
    ? fileBadgeFromDocKind(doc.metadata.kind, doc.metadata.fileName)
    : null;

  const handleCopyPath = async () => {
    if (!filePath) return;
    try {
      await copyTextToClipboard(filePath);
      onNotify("Copied file path");
    } catch {
      onNotify("Could not copy path");
    }
  };

  const handleReveal = async () => {
    if (!filePath) return;
    try {
      await revealInFinder(filePath);
    } catch (err) {
      onNotify(formatError(err));
    }
  };

  const submitTag = () => {
    const clean = tagDraft.trim();
    if (!clean) return;
    onAddTag(clean);
    setTagDraft("");
  };

  if (!doc) {
    return <p className="drawer-hint ri-empty-hint">Open a document to inspect metadata and summary.</p>;
  }

  return (
    <div className="file-info-body ri-file-info-body">
      <section className="file-info-hero">
        <h3 className="file-info-name">{doc.metadata.fileName}</h3>
        <div className="file-info-quick-actions">
          <button
            type="button"
            className={`mac-btn pill-tool ${pinned ? "is-pinned" : ""}`}
            onClick={onTogglePin}
            disabled={!filePath}
          >
            <PinIcon filled={pinned} />
            <span>{pinned ? "Pinned" : "Pin"}</span>
          </button>
          <button
            type="button"
            className="mac-btn pill-tool"
            onClick={() => void handleCopyPath()}
            disabled={!filePath}
          >
            <CopyIcon />
            <span>Copy Path</span>
          </button>
          <button
            type="button"
            className="mac-btn pill-tool"
            onClick={() => void handleReveal()}
            disabled={!filePath}
          >
            <RevealIcon />
            <span>Finder</span>
          </button>
        </div>
      </section>

      <section className="file-info-section">
        <span className="drawer-label">Details</span>
        <dl className="inspector-list file-info-dl">
          <div className="inspector-row">
            <dt>Type</dt>
            <dd>{badge}</dd>
          </div>
          <div className="inspector-row">
            <dt>Size</dt>
            <dd className="tabular-nums">
              {formatBytes(fileInfo?.sizeBytes ?? doc.metadata.sizeBytes)}
            </dd>
          </div>
          <div className="inspector-row">
            <dt>{summary.metricLabel}</dt>
            <dd className="tabular-nums">{summary.metricValue}</dd>
          </div>
          <div className="inspector-row">
            <dt>Encoding</dt>
            <dd>{infoLoading ? "Checking..." : (fileInfo?.encoding ?? "Unknown")}</dd>
          </div>
          <div className="inspector-row">
            <dt>Created</dt>
            <dd className="tabular-nums">
              {infoLoading ? "Loading..." : formatTimestamp(fileInfo?.createdMs ?? null)}
            </dd>
          </div>
          <div className="inspector-row">
            <dt>Modified</dt>
            <dd className="tabular-nums">
              {infoLoading ? "Loading..." : formatTimestamp(fileInfo?.modifiedMs ?? null)}
            </dd>
          </div>
          {fileInfo?.isReadonly && (
            <div className="inspector-row">
              <dt>Access</dt>
              <dd>Read-only</dd>
            </div>
          )}
          {doc.metadata.kind === "pdf" && (
            <div className="inspector-row">
              <dt>PDF Type</dt>
              <dd>
                {pdfLoading ? (
                  "Inspecting..."
                ) : pdfReport ? (
                  <span
                    className={`pdf-class-pill ${
                      pdfReport.classification === "TextBased" ? "is-text" : "is-scan"
                    }`}
                  >
                    {pdfReport.classification === "TextBased"
                      ? "Text-Based"
                      : pdfReport.classification === "ImageBased"
                        ? "Image-Based"
                        : pdfReport.classification}
                  </span>
                ) : (
                  "Unknown"
                )}
              </dd>
            </div>
          )}
          {filePath && (
            <div className="inspector-row is-path">
              <dt>Path</dt>
              <dd title={filePath}>{filePath}</dd>
            </div>
          )}
        </dl>
        {error && <p className="chat-error" role="alert">{error}</p>}
      </section>

      {filePath && experimentalFeatures && (
        <section className="file-info-section">
          <span className="drawer-label">
            <TagIcon />
            <span>Tags <span className="exp-badge">Experimental</span></span>
          </span>
          <div className="file-tags-list">
            {tags.map((tag) => (
              <span key={tag} className="file-tag-chip">
                <span>#{tag}</span>
                <button
                  type="button"
                  className="file-tag-remove"
                  aria-label={`Remove tag ${tag}`}
                  onClick={() => onRemoveTag(tag)}
                >
                  <CloseIcon />
                </button>
              </span>
            ))}
          </div>
          <div className="file-tag-input-row">
            <input
              type="text"
              className="sidebar-filter-input file-tag-input"
              placeholder="Add tag (e.g. Q1, legal)..."
              value={tagDraft}
              maxLength={24}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitTag();
                }
              }}
            />
            <button
              type="button"
              className="mac-btn pill-tool"
              disabled={!tagDraft.trim()}
              onClick={submitTag}
            >
              <PlusIcon />
              <span>Add</span>
            </button>
          </div>
        </section>
      )}

      <section className="file-info-section file-summary-card">
        <div className="file-summary-head">
          <span className="drawer-label">Smart Auto-Summary</span>
          <span className="file-summary-badge">Local</span>
        </div>
        <p className="file-summary-headline">{summary.headline}</p>
        <p className="file-summary-structure">{summary.structureLine}</p>
        {summary.excerpt && (
          <p className="file-summary-excerpt">{summary.excerpt}</p>
        )}
        {summary.keyHeadings.length > 0 && (
          <div className="file-summary-block">
            <span className="file-summary-sub">Key Sections</span>
            <ul className="file-summary-list">
              {summary.keyHeadings.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </div>
        )}
        {summary.topTerms.length > 0 && (
          <div className="file-summary-block">
            <span className="file-summary-sub">Top Terms</span>
            <div className="file-summary-terms">
              {summary.topTerms.map((term) => (
                <span key={term} className="file-term-pill">
                  {term}
                </span>
              ))}
            </div>
          </div>
        )}
        {aiModelEnabled && (
          <button
            type="button"
            className="mac-btn primary full-width"
            onClick={() =>
              onSummarizeWithAi(
                `Provide a concise executive summary of ${doc.metadata.fileName} with key takeaways and action items.`
              )
            }
          >
            <ChatIcon />
            <span>Summarize with AI</span>
          </button>
        )}
      </section>
    </div>
  );
}

export function FileInfoPanel(props: Props) {
  const { open, onClose, doc } = props;
  const badge = doc
    ? fileBadgeFromDocKind(doc.metadata.kind, doc.metadata.fileName)
    : null;

  return (
    <>
      <div
        className={`drawer-scrim ${open ? "is-open" : ""}`}
        aria-hidden="true"
        onClick={onClose}
      />
      <aside
        className={`side-drawer file-info-drawer ${open ? "is-open" : ""}`}
        aria-label="Smart File Info"
        aria-hidden={!open}
        inert={!open}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
        }}
      >
        <div className="drawer-header">
          <div className="file-info-header-title">
            {badge && <FileKindIcon kind={badge} />}
            <strong>File Info</strong>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close File Info"
            title="Close (Esc or Cmd+I)"
          >
            <CloseIcon />
          </button>
        </div>
        <FileInfoContent
          active={open}
          doc={props.doc}
          filePath={props.filePath}
          pdfPageCount={props.pdfPageCount}
          pinned={props.pinned}
          tags={props.tags}
          aiModelEnabled={props.aiModelEnabled}
          onTogglePin={props.onTogglePin}
          onAddTag={props.onAddTag}
          onRemoveTag={props.onRemoveTag}
          onSummarizeWithAi={props.onSummarizeWithAi}
          onNotify={props.onNotify}
        />
      </aside>
    </>
  );
}
