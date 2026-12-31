import { useEffect, useMemo, useRef, useState } from "react";
import { fileBadgeFromDocKind, formatError } from "../lib/format";
import { exportDocumentAs, promptSaveAs } from "../lib/ipc";
import type { DocKind, SaveResponse } from "../types/document";
import {
  CheckIcon,
  CloseIcon,
  ExportIcon,
  FileTextIcon,
  KindBadge,
  PrinterIcon,
  SearchIcon,
} from "./Icons";

type ExportOptionId = "markdown" | "text" | "html" | "csv" | "json" | "print";
type CsvDelimiter = "," | ";" | "\t";
type ExportSortMode = "recommended" | "name";

interface ExportOption {
  id: ExportOptionId;
  label: string;
  extension?: string;
  description: string;
  filterName?: string;
  isPrint?: boolean;
}

interface Props {
  open: boolean;
  onClose: () => void;
  docId: string | null;
  docKind: DocKind | null;
  fileName: string | null;
  filePath: string | null;
  onExportHtml: () => Promise<SaveResponse | null>;
  onPrintPdf: () => void;
  onSuccess: (res: SaveResponse) => void;
}

function replaceExtension(filePath: string | null, fileName: string | null, nextExt: string): string | undefined {
  const base = filePath ?? fileName;
  if (!base) return undefined;
  const dot = base.lastIndexOf(".");
  const sep = Math.max(base.lastIndexOf("/"), base.lastIndexOf("\\"));
  const stem = dot > sep ? base.slice(0, dot) : base;
  return `${stem}.${nextExt}`;
}

function optionsForKind(kind: DocKind | null): ExportOption[] {
  if (!kind) return [];
  if (kind === "markdown" || kind === "docx" || kind === "pptx") {
    return [
      {
        id: "markdown",
        label: "Markdown (.md)",
        extension: "md",
        filterName: "Markdown",
        description: "Clean portable Markdown preserving structure and headings.",
      },
      {
        id: "text",
        label: "Plain Text (.txt)",
        extension: "txt",
        filterName: "Plain Text",
        description: "Unformatted text suitable for notes, search, or scripting.",
      },
      {
        id: "html",
        label: "Standalone Styled HTML (.html)",
        extension: "html",
        filterName: "HTML",
        description: "Self-contained HTML file with inline typography styles.",
      },
      {
        id: "print",
        label: "Print / Save as PDF",
        description: "Opens the native macOS print dialog to print or save a PDF.",
        isPrint: true,
      },
    ];
  }
  if (kind === "csv" || kind === "tsv" || kind === "spreadsheet") {
    return [
      {
        id: "csv",
        label: "CSV (.csv)",
        extension: "csv",
        filterName: "CSV",
        description: "Export the active sheet as delimited values with custom separator.",
      },
      {
        id: "json",
        label: "JSON (.json)",
        extension: "json",
        filterName: "JSON",
        description: "Pretty-printed array of row objects keyed by column header.",
      },
      {
        id: "markdown",
        label: "Markdown Table (.md)",
        extension: "md",
        filterName: "Markdown",
        description: "GitHub-flavored Markdown table for documentation or READMEs.",
      },
      {
        id: "text",
        label: "Plain Text (.txt)",
        extension: "txt",
        filterName: "Plain Text",
        description: "Tab-separated plain text representation of the active sheet.",
      },
    ];
  }
  return [
    {
      id: "print",
      label: "Print / Save as PDF",
      description: "Opens the native macOS print dialog to print or save a PDF copy.",
      isPrint: true,
    },
  ];
}

export function ExportModal({
  open,
  onClose,
  docId,
  docKind,
  fileName,
  filePath,
  onExportHtml,
  onPrintPdf,
  onSuccess,
}: Props) {
  const options = useMemo(() => optionsForKind(docKind), [docKind]);
  const [selectedId, setSelectedId] = useState<ExportOptionId>("markdown");
  const [delimiter, setDelimiter] = useState<CsvDelimiter>(",");
  const [filterQuery, setFilterQuery] = useState("");
  const [sortMode, setSortMode] = useState<ExportSortMode>("recommended");
  const [exporting, setExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedId(options[0]?.id ?? "print");
    setDelimiter(docKind === "tsv" ? "\t" : ",");
    setFilterQuery("");
    setSortMode("recommended");
    setExporting(false);
    setStatusMessage(null);
    setError(null);
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [open, docKind, options]);

  const visibleOptions = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    const filtered = q
      ? options.filter(
          (o) =>
            o.label.toLowerCase().includes(q) ||
            o.description.toLowerCase().includes(q) ||
            (o.extension ?? "").toLowerCase().includes(q)
        )
      : options;
    if (sortMode === "name") {
      return [...filtered].sort((a, b) => a.label.localeCompare(b.label));
    }
    return filtered;
  }, [options, filterQuery, sortMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose]);

  const isOpen = open && Boolean(docKind && docId);
  const selectedOption = visibleOptions.find((o) => o.id === selectedId) ?? visibleOptions[0];

  const handleExport = async () => {
    if (!isOpen || !docId || !selectedOption || exporting) return;
    setError(null);
    setStatusMessage(null);

    if (selectedOption.id === "print") {
      onClose();
      onPrintPdf();
      return;
    }

    setExporting(true);
    try {
      let res: SaveResponse | null = null;
      if (selectedOption.id === "html") {
        res = await onExportHtml();
      } else {
        const ext = selectedOption.extension ?? selectedOption.id;
        const defaultPath = replaceExtension(filePath, fileName, ext);
        const savePath = await promptSaveAs({
          defaultPath,
          filterName: selectedOption.filterName ?? ext.toUpperCase(),
          extensions: [ext],
        });
        if (!savePath) {
          setExporting(false);
          return;
        }
        res = await exportDocumentAs({
          docId,
          format: selectedOption.id,
          savePath,
          csvDelimiter: selectedOption.id === "csv" ? delimiter : undefined,
        });
      }

      if (res) {
        setStatusMessage("Export completed successfully.");
        onSuccess(res);
        closeTimerRef.current = window.setTimeout(() => {
          onClose();
        }, 650);
      }
    } catch (err) {
      setError(formatError(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className={`palette-backdrop export-backdrop ${isOpen ? "is-open" : ""}`}
      aria-hidden={!isOpen}
      inert={!isOpen}
      onClick={onClose}
    >
      <div
        className={`palette-card export-modal ${isOpen ? "is-open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !exporting && !e.shiftKey) {
            e.preventDefault();
            void handleExport();
          }
        }}
      >
        <div className="modal-header">
          <div>
            <h2 id="export-modal-title">Export Document</h2>
            <p className="modal-subtitle export-doc-line">
              {docKind && (
                <KindBadge kind={fileBadgeFromDocKind(docKind, fileName ?? undefined)} compact />
              )}
              <span>{fileName ?? "Untitled"}</span>
            </p>
          </div>
          <button
            className="icon-btn"
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            title="Close (Esc)"
          >
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="export-filter-row">
          <div className="export-filter-input-wrap">
            <SearchIcon size={13} />
            <input
              type="text"
              className="export-filter-input"
              aria-label="Filter export formats"
              placeholder="Filter formats..."
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
            />
            {filterQuery && (
              <button
                type="button"
                className="sidebar-filter-clear"
                aria-label="Clear format filter"
                onClick={() => setFilterQuery("")}
              >
                <CloseIcon size={11} />
              </button>
            )}
          </div>
          <div className="export-sort-toggle" role="group" aria-label="Sort export formats">
            <button
              type="button"
              aria-pressed={sortMode === "recommended"}
              className={`filter-pill ${sortMode === "recommended" ? "is-active" : ""}`}
              onClick={() => setSortMode("recommended")}
            >
              Recommended
            </button>
            <button
              type="button"
              aria-pressed={sortMode === "name"}
              className={`filter-pill ${sortMode === "name" ? "is-active" : ""}`}
              onClick={() => setSortMode("name")}
            >
              Name
            </button>
          </div>
        </div>

        <div className="export-options-list" role="radiogroup" aria-label="Export format">
          {visibleOptions.length === 0 ? (
            <div className="palette-empty">
              No export formats match &quot;{filterQuery.trim()}&quot;.
            </div>
          ) : visibleOptions.map((option) => {
            const isActive = option.id === selectedOption?.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={isActive}
                className={`export-option-card ${isActive ? "is-selected" : ""}`}
                onClick={() => {
                  setSelectedId(option.id);
                  setError(null);
                  setStatusMessage(null);
                }}
              >
                <span className="export-option-icon" aria-hidden="true">
                  {option.isPrint ? <PrinterIcon size={15} /> : <FileTextIcon size={15} />}
                </span>
                <span className="export-option-copy">
                  <span className="export-option-label">{option.label}</span>
                  <span className="export-option-desc">{option.description}</span>
                </span>
                <span className={`export-option-check ${isActive ? "is-checked" : ""}`} aria-hidden="true">
                  {isActive && <CheckIcon size={12} />}
                </span>
              </button>
            );
          })}
        </div>

        {selectedOption?.id === "csv" && (
          <div className="export-delimiter-row">
            <span className="drawer-label">CSV Delimiter</span>
            <div className="segmented-toggle" role="radiogroup" aria-label="CSV delimiter">
              <div className="seg-track seg-track-3">
                <span
                  className="seg-thumb"
                  aria-hidden="true"
                  style={{
                    transform: `translateX(${delimiter === "," ? 0 : delimiter === ";" ? 100 : 200}%)`,
                  }}
                />
                <button
                  type="button"
                  role="radio"
                  aria-checked={delimiter === ","}
                  className={`segmented-btn ${delimiter === "," ? "active" : ""}`}
                  onClick={() => setDelimiter(",")}
                >
                  Comma (,)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={delimiter === ";"}
                  className={`segmented-btn ${delimiter === ";" ? "active" : ""}`}
                  onClick={() => setDelimiter(";")}
                >
                  Semicolon (;)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={delimiter === "\t"}
                  className={`segmented-btn ${delimiter === "\t" ? "active" : ""}`}
                  onClick={() => setDelimiter("\t")}
                >
                  Tab
                </button>
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="viewer-inline-error export-feedback" role="alert">
            {error}
          </div>
        )}

        {statusMessage && (
          <div className="export-success-banner" role="status">
            <CheckIcon size={14} />
            <span>{statusMessage}</span>
          </div>
        )}

        <div className="modal-footer">
          <span className="modal-hint">
            Press <kbd className="kbd-pill">Esc</kbd> to cancel
          </span>
          <div className="export-footer-actions">
            <button className="mac-btn" type="button" disabled={exporting} onClick={onClose}>
              Cancel
            </button>
            <button
              className="mac-btn primary"
              type="button"
              disabled={exporting || Boolean(statusMessage) || !selectedOption}
              onClick={() => void handleExport()}
            >
              {selectedOption?.isPrint ? <PrinterIcon size={14} /> : <ExportIcon size={14} />}
              <span>
                {exporting
                  ? "Exporting..."
                  : selectedOption?.isPrint
                    ? "Open Print Dialog"
                    : "Export..."}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
