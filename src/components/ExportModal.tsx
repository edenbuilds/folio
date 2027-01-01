import { useEffect, useMemo, useRef, useState } from "react";
import { fileBadgeFromDocKind, fileBadgeFromPath, formatBytes, formatError } from "../lib/format";
import { exportDocumentAs, exportFilesToZip, promptSaveAs } from "../lib/ipc";
import type { WorkspaceGroup } from "../lib/workspaceGroups";
import type { DocKind, SaveResponse } from "../types/document";
import {
  ArchiveIcon,
  CheckIcon,
  CloseIcon,
  ExportIcon,
  FileTextIcon,
  FileKindIcon,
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

export interface BatchExportCandidate {
  path: string;
  name: string;
  badge: ReturnType<typeof fileBadgeFromPath>;
}

interface Props {
  open: boolean;
  onClose: () => void;
  docId: string | null;
  docKind: DocKind | null;
  fileName: string | null;
  filePath: string | null;
  initialMode?: "single" | "batch";
  initialGroupId?: string | null;
  openFiles?: BatchExportCandidate[];
  groups?: WorkspaceGroup[];
  onExportHtml: () => Promise<SaveResponse | null>;
  onPrintPdf: () => void;
  onSuccess: (res: SaveResponse) => void;
  onNotify?: (msg: string) => void;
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
  initialMode = "single",
  initialGroupId = null,
  openFiles = [],
  groups = [],
  onExportHtml,
  onPrintPdf,
  onSuccess,
  onNotify,
}: Props) {
  const options = useMemo(() => optionsForKind(docKind), [docKind]);
  const [mode, setMode] = useState<"single" | "batch">(initialMode);
  const [selectedId, setSelectedId] = useState<ExportOptionId>("markdown");
  const [delimiter, setDelimiter] = useState<CsvDelimiter>(",");
  const [filterQuery, setFilterQuery] = useState("");
  const [sortMode, setSortMode] = useState<ExportSortMode>("recommended");
  const [selectedBatchPaths, setSelectedBatchPaths] = useState<string[]>([]);
  const [selectedGroupName, setSelectedGroupName] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflictSuggestedName, setConflictSuggestedName] = useState<string | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const batchCandidates = useMemo<BatchExportCandidate[]>(() => {
    const map = new Map<string, BatchExportCandidate>();
    for (const f of openFiles) {
      map.set(f.path, f);
    }
    for (const g of groups) {
      for (const p of g.filePaths) {
        if (!map.has(p)) {
          const slash = p.lastIndexOf("/");
          const name = slash >= 0 ? p.slice(slash + 1) : p;
          map.set(p, { path: p, name, badge: fileBadgeFromPath(p) });
        }
      }
    }
    return [...map.values()];
  }, [openFiles, groups]);

  useEffect(() => {
    if (!open) return;
    const defaultToBatch = initialMode === "batch" || !docKind;
    setMode(defaultToBatch ? "batch" : "single");
    setSelectedId(options[0]?.id ?? "print");
    setDelimiter(docKind === "tsv" ? "\t" : ",");
    setFilterQuery("");
    setSortMode("recommended");
    if (initialGroupId) {
      const grp = groups.find((g) => g.id === initialGroupId);
      setSelectedBatchPaths(grp ? [...grp.filePaths] : []);
      setSelectedGroupName(grp?.name ?? null);
    } else {
      setSelectedBatchPaths(openFiles.map((f) => f.path));
      setSelectedGroupName(null);
    }
    setExporting(false);
    setStatusMessage(null);
    setError(null);
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [open, docKind, options, initialMode, initialGroupId]);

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

  const isOpen = open && (Boolean(docKind && docId) || mode === "batch");
  const selectedOption = visibleOptions.find((o) => o.id === selectedId) ?? visibleOptions[0];

  const toggleBatchPath = (p: string) => {
    setSelectedGroupName(null);
    setSelectedBatchPaths((prev) =>
      prev.includes(p) ? prev.filter((item) => item !== p) : [...prev, p]
    );
  };

  const handleBatchZipExport = async (suggestedNameOverride?: string) => {
    if (selectedBatchPaths.length === 0 || exporting) return;
    setError(null);
    setConflictSuggestedName(null);
    setStatusMessage(null);
    setExporting(true);
    try {
      const slug = (selectedGroupName ?? "folio-bundle")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "folio-bundle";
      const destZipPath = await promptSaveAs({
        defaultPath: suggestedNameOverride ?? `${slug}.zip`,
        filterName: "ZIP Archive",
        extensions: ["zip"],
      });
      if (!destZipPath) {
        setExporting(false);
        return;
      }
      const res = await exportFilesToZip(selectedBatchPaths, destZipPath);
      const summary = `Exported ${res.fileCount} ${res.fileCount === 1 ? "file" : "files"} (${formatBytes(res.bytesWritten)}) to ZIP.`;
      setStatusMessage(summary);
      onNotify?.(summary);
      closeTimerRef.current = window.setTimeout(() => {
        onClose();
      }, 800);
    } catch (err) {
      const msg = formatError(err);
      setError(msg);
      if (/already exists|will not be overwritten/i.test(msg)) {
        const slug = (selectedGroupName ?? "folio-bundle")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "folio-bundle";
        setConflictSuggestedName(`${slug}-${Date.now().toString().slice(-4)}.zip`);
      }
    } finally {
      setExporting(false);
    }
  };

  const handleExport = async () => {
    if (mode === "batch") {
      await handleBatchZipExport();
      return;
    }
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
            <h2 id="export-modal-title">
              {mode === "batch" ? "Batch / Group Export to ZIP" : "Export Document"}
            </h2>
            <p className="modal-subtitle export-doc-line">
              {mode === "batch" ? (
                <span>
                  {selectedBatchPaths.length} {selectedBatchPaths.length === 1 ? "file" : "files"} selected
                </span>
              ) : (
                <>
                  {docKind && (
                    <FileKindIcon kind={fileBadgeFromDocKind(docKind, fileName ?? undefined)} />
                  )}
                  <span>{fileName ?? "Untitled"}</span>
                </>
              )}
            </p>
          </div>
          <button
            className="icon-btn"
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            title="Close (Esc)"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="export-mode-tabs" role="tablist" aria-label="Export mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "single"}
            disabled={!docKind || !docId}
            className={`filter-pill ${mode === "single" ? "is-active" : ""}`}
            onClick={() => {
              setMode("single");
              setError(null);
              setStatusMessage(null);
            }}
          >
            Current Document
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "batch"}
            className={`filter-pill ${mode === "batch" ? "is-active" : ""}`}
            onClick={() => {
              setMode("batch");
              setError(null);
              setStatusMessage(null);
            }}
          >
            <ArchiveIcon />
            <span>Batch / Group ZIP</span>
          </button>
        </div>

        {mode === "batch" ? (
          <div className="export-batch-body">
            <div className="export-batch-quick-row">
              {groups.map((grp) => (
                <button
                  key={grp.id}
                  type="button"
                  className={`filter-pill ${selectedGroupName === grp.name ? "is-active" : ""}`}
                  onClick={() => {
                    setSelectedBatchPaths([...grp.filePaths]);
                    setSelectedGroupName(grp.name);
                  }}
                >
                  <span
                    className="group-color-dot"
                    style={{ background: grp.color || "#3760F9" }}
                    aria-hidden="true"
                  />
                  <span>{grp.name} ({grp.filePaths.length})</span>
                </button>
              ))}
              {openFiles.length > 0 && (
                <button
                  type="button"
                  className="filter-pill"
                  onClick={() => {
                    setSelectedBatchPaths(openFiles.map((f) => f.path));
                    setSelectedGroupName(null);
                  }}
                >
                  All Open ({openFiles.length})
                </button>
              )}
              {selectedBatchPaths.length > 0 && (
                <button
                  type="button"
                  className="filter-pill"
                  onClick={() => {
                    setSelectedBatchPaths([]);
                    setSelectedGroupName(null);
                  }}
                >
                  Clear
                </button>
              )}
            </div>

            <div className="export-batch-list" role="group" aria-label="Files to include in ZIP">
              {batchCandidates.length === 0 ? (
                <div className="palette-empty">
                  Open files or add files to a Group to bundle them into a ZIP archive.
                </div>
              ) : (
                batchCandidates.map((item) => {
                  const checked = selectedBatchPaths.includes(item.path);
                  return (
                    <label
                      key={item.path}
                      className={`export-batch-item ${checked ? "is-selected" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBatchPath(item.path)}
                      />
                      <FileKindIcon kind={item.badge} />
                      <span className="export-batch-copy">
                        <span className="export-batch-name">{item.name}</span>
                        <span className="export-batch-path">{item.path}</span>
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="export-filter-row">
          <div className="export-filter-input-wrap">
            <SearchIcon />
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
                <CloseIcon />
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
                  {option.isPrint ? <PrinterIcon /> : <FileTextIcon />}
                </span>
                <span className="export-option-copy">
                  <span className="export-option-label">{option.label}</span>
                  <span className="export-option-desc">{option.description}</span>
                </span>
                <span className={`export-option-check ${isActive ? "is-checked" : ""}`} aria-hidden="true">
                  {isActive && <CheckIcon />}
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
          </>
        )}

        {error && (
          <div className="viewer-inline-error export-feedback" role="alert">
            <span>{error}</span>
            {conflictSuggestedName && mode === "batch" && (
              <button
                type="button"
                className="mac-btn"
                style={{ marginLeft: 10 }}
                onClick={() => void handleBatchZipExport(conflictSuggestedName)}
              >
                Save with a new name
              </button>
            )}
          </div>
        )}

        {statusMessage && (
          <div className="export-success-banner" role="status">
            <CheckIcon />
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
              disabled={
                exporting ||
                Boolean(statusMessage) ||
                (mode === "batch" ? selectedBatchPaths.length === 0 : !selectedOption)
              }
              onClick={() => void handleExport()}
            >
              {mode === "batch" ? (
                <ArchiveIcon />
              ) : selectedOption?.isPrint ? (
                <PrinterIcon />
              ) : (
                <ExportIcon />
              )}
              <span>
                {exporting
                  ? "Exporting..."
                  : mode === "batch"
                    ? `Export ${selectedBatchPaths.length} to ZIP...`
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
