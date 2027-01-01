import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  setWasmSource,
  useXlsxViewerController,
  XlsxViewer,
  type XlsxCellAddress,
} from "@extend-ai/react-xlsx";
import BarChart3 from "lucide-react/icons/bar-chart-3";
import Check from "lucide-react/icons/check";
import Copy from "lucide-react/icons/copy";
import Eye from "lucide-react/icons/eye";
import FileSpreadsheet from "lucide-react/icons/file-spreadsheet";
import Pencil from "lucide-react/icons/pencil";
import Redo2 from "lucide-react/icons/redo-2";
import Undo2 from "lucide-react/icons/undo-2";
import ZoomIn from "lucide-react/icons/zoom-in";
import ZoomOut from "lucide-react/icons/zoom-out";
import { columnIndexToLabel, formatError } from "../lib/format";
import { readXlsxBytes, saveXlsxBytes } from "../lib/ipc";
import type {
  SearchMatchState,
  SheetInfo,
  TabularViewerHandle,
} from "../types/document";
import "./officekit-xlsx.css";

const DUKE_WASM_URL = "docstream://localhost/wasm/duke_sheets_wasm_bg.wasm";

let wasmConfigured = false;

function ensureDukeWasmConfigured(): void {
  if (!wasmConfigured) {
    setWasmSource(DUKE_WASM_URL);
    wasmConfigured = true;
  }
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(""));
}

function toA1(row: number, col: number): string {
  return `${columnIndexToLabel(col)}${row + 1}`;
}

interface Props {
  docId: string;
  fileName: string;
  sheets: SheetInfo[];
  activeSheetIndex: number;
  onSelectSheet: (index: number) => void;
  searchQuery: string;
  zoomPercent: number;
  onMatchStateChange: (state: SearchMatchState) => void;
  editMode: boolean;
  isActive?: boolean;
  isDark?: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onScrollTopChange: (scrollTop: number) => void;
}

export const OfficeKitXlsxViewer = forwardRef<TabularViewerHandle, Props>(
  function OfficeKitXlsxViewer(
    {
      docId,
      fileName,
      sheets,
      activeSheetIndex,
      onSelectSheet,
      searchQuery,
      zoomPercent,
      onMatchStateChange,
      editMode,
      isActive = true,
      isDark = false,
      onDirtyChange,
      onScrollTopChange,
    },
    ref
  ) {
    ensureDukeWasmConfigured();

    const rootRef = useRef<HTMLDivElement | null>(null);
    const stageRef = useRef<HTMLDivElement | null>(null);
    const [stageHeight, setStageHeight] = useState<number>(0);
    const [fileBuffer, setFileBuffer] = useState<ArrayBuffer | undefined>(undefined);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [loadingBytes, setLoadingBytes] = useState(true);
    const [copiedFeedback, setCopiedFeedback] = useState(false);
    const [dirty, setDirty] = useState(false);
    const [hits, setHits] = useState<XlsxCellAddress[]>([]);
    const [hitIndex, setHitIndex] = useState(0);
    const baselineTurnRef = useRef<string | undefined>(undefined);
    const dirtyRef = useRef(false);
    const copyTimerRef = useRef<number | null>(null);

    const markDirty = useCallback(
      (next: boolean) => {
        if (dirtyRef.current !== next) {
          dirtyRef.current = next;
          setDirty(next);
          onDirtyChange(next);
        }
      },
      [onDirtyChange]
    );

    useEffect(() => {
      let cancelled = false;
      setLoadingBytes(true);
      setLoadError(null);
      setFileBuffer(undefined);
      baselineTurnRef.current = undefined;
      markDirty(false);

      readXlsxBytes(docId)
        .then((b64) => {
          if (cancelled) return;
          setFileBuffer(base64ToArrayBuffer(b64));
          setLoadingBytes(false);
        })
        .catch((err) => {
          if (cancelled) return;
          setLoadError(formatError(err));
          setLoadingBytes(false);
        });

      return () => {
        cancelled = true;
      };
    }, [docId, markDirty]);

    useEffect(() => {
      return () => {
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
      };
    }, []);

    const controller = useXlsxViewerController({
      file: fileBuffer,
      fileName,
      readOnly: !editMode,
      useWorker: false,
      showHiddenSheets: false,
    });

    // Sync baseline turn once the workbook loads, then mark dirty on any subsequent edit.
    useEffect(() => {
      if (!controller.activeSheet) return;
      if (baselineTurnRef.current === undefined) {
        baselineTurnRef.current = controller.undoTurnId;
      }
      return controller.subscribeToRevision(() => {
        if (!editMode) return;
        markDirty(true);
      });
    }, [controller, controller.activeSheet, controller.undoTurnId, editMode, markDirty]);

    // Measure the stage height explicitly so WKWebView always gives the grid
    // a concrete pixel height instead of collapsing through display: contents.
    useEffect(() => {
      const el = stageRef.current;
      if (!el) return;

      const updateSize = () => {
        const nextHeight = Math.floor(el.getBoundingClientRect().height);
        if (nextHeight > 0) {
          setStageHeight((prev) => (prev === nextHeight ? prev : nextHeight));
        }
      };

      updateSize();
      const observer = new ResizeObserver(updateSize);
      observer.observe(el);
      return () => {
        observer.disconnect();
      };
    }, [loadingBytes, loadError, fileBuffer]);

    // Sync external zoom percent changes only when the host prop actually changes.
    // @extend-ai/react-xlsx stores zoomScale as a percentage integer in [10, 400] (100 = 100%).
    const lastExternalZoomRef = useRef<number>(zoomPercent);
    useEffect(() => {
      if (!controller.activeSheet) return;
      if (lastExternalZoomRef.current === zoomPercent) return;
      lastExternalZoomRef.current = zoomPercent;
      const desired = Math.max(10, Math.min(400, Math.round(zoomPercent)));
      if (Math.round(controller.zoomScale) !== desired) {
        controller.setZoomScale(desired);
      }
    }, [zoomPercent, controller]);

    // Keep host tab activeSheetIndex synchronized with OfficeKit sheet tabs.
    const prevSheetIdxRef = useRef(activeSheetIndex);
    useEffect(() => {
      if (!controller.activeSheet) return;
      if (controller.activeSheetIndex !== prevSheetIdxRef.current) {
        prevSheetIdxRef.current = controller.activeSheetIndex;
        onSelectSheet(controller.activeSheetIndex);
      }
    }, [controller.activeSheet, controller.activeSheetIndex, onSelectSheet]);

    useEffect(() => {
      if (!controller.activeSheet) return;
      if (activeSheetIndex !== prevSheetIdxRef.current) {
        const count = controller.sheets.length;
        if (activeSheetIndex >= 0 && activeSheetIndex < count) {
          prevSheetIdxRef.current = activeSheetIndex;
          controller.setActiveSheetIndex(activeSheetIndex);
        }
      }
    }, [activeSheetIndex, controller]);

    // Search cells across active sheet and highlight matches.
    useEffect(() => {
      const sheet = controller.activeSheet;
      const query = searchQuery.trim().toLowerCase();
      if (!sheet || !query) {
        setHits([]);
        setHitIndex(0);
        controller.clearHighlightedRanges();
        onMatchStateChange({ currentMatch: 0, totalMatches: 0 });
        return;
      }

      const found: XlsxCellAddress[] = [];
      const maxRow = Math.min(sheet.maxUsedRow ?? sheet.rowCount - 1, 2000);
      const maxCol = Math.min(sheet.maxUsedCol ?? sheet.colCount - 1, 200);
      const maxHits = 500;
      const getVal = (sheet as unknown as { getCellValue?: (r: number, c: number) => unknown }).getCellValue;
      const cellsMap = (sheet as unknown as { cells?: Record<string, unknown> }).cells;

      if (cellsMap && typeof cellsMap === "object") {
        for (const [key, raw] of Object.entries(cellsMap)) {
          if (found.length >= maxHits) break;
          const text = raw == null ? "" : String(raw);
          if (!text.toLowerCase().includes(query)) continue;
          const parts = key.split(",");
          if (parts.length === 2) {
            const r = Number(parts[0]);
            const c = Number(parts[1]);
            if (Number.isFinite(r) && Number.isFinite(c)) {
              found.push({ row: r, col: c });
            }
          }
        }
      } else if (typeof getVal === "function") {
        for (let r = 0; r <= maxRow && found.length < maxHits; r += 1) {
          for (let c = 0; c <= maxCol && found.length < maxHits; c += 1) {
            const raw = getVal.call(sheet, r, c);
            if (raw != null && String(raw).toLowerCase().includes(query)) {
              found.push({ row: r, col: c });
            }
          }
        }
      }

      // Also scan cached formula values if any matched.
      if (found.length === 0 && sheet.cachedFormulaValues) {
        for (const [addr, val] of Object.entries(sheet.cachedFormulaValues)) {
          if (found.length >= maxHits) break;
          if (!String(val).toLowerCase().includes(query)) continue;
          const m = /^([A-Z]+)(\d+)$/i.exec(addr);
          if (!m) continue;
          const letters = m[1].toUpperCase();
          let col = 0;
          for (let i = 0; i < letters.length; i += 1) {
            col = col * 26 + (letters.charCodeAt(i) - 64);
          }
          found.push({ row: Number(m[2]) - 1, col: col - 1 });
        }
      }

      setHits(found);
      setHitIndex(0);
      if (found.length > 0) {
        const refs = found.slice(0, 60).map((pos) => toA1(pos.row, pos.col));
        controller.highlightRanges(refs);
      } else {
        controller.clearHighlightedRanges();
      }
      onMatchStateChange({
        currentMatch: found.length > 0 ? 1 : 0,
        totalMatches: found.length,
      });
    }, [searchQuery, controller, controller.activeSheet, onMatchStateChange]);

    useEffect(() => {
      if (hits.length === 0) return;
      const clamped = ((hitIndex % hits.length) + hits.length) % hits.length;
      const target = hits[clamped];
      controller.revealRange({ start: target, end: target });
      onMatchStateChange({ currentMatch: clamped + 1, totalMatches: hits.length });
    }, [hitIndex, hits, controller, onMatchStateChange]);

    const flashCopied = useCallback(() => {
      setCopiedFeedback(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedFeedback(false);
        copyTimerRef.current = null;
      }, 1500);
    }, []);

    const handleCopyButton = useCallback(async () => {
      const nativeSel = window.getSelection();
      if (nativeSel && !nativeSel.isCollapsed && nativeSel.toString().length > 0) {
        try {
          await navigator.clipboard.writeText(nativeSel.toString());
          flashCopied();
          return;
        } catch {
          // Fall through to controller copy.
        }
      }
      const ok = await controller.copySelectionToClipboard();
      if (ok) flashCopied();
    }, [controller, flashCopied]);

    // Scoped Cmd+A and Cmd+C handling so selecting and copying always stay inside the sheet.
    const handleKeyDownCapture = useCallback(
      (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (!isActive || !(e.metaKey || e.ctrlKey) || e.altKey) return;
        const target = e.target as HTMLElement | null;
        const isEditableInput =
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable);

        const key = e.key.toLowerCase();
        if (key === "a" && !isEditableInput && !e.shiftKey) {
          const sheet = controller.activeSheet;
          if (!sheet) return;
          e.preventDefault();
          e.stopPropagation();
          const endRow = Math.max(0, sheet.maxUsedRow ?? Math.max(0, sheet.rowCount - 1));
          const endCol = Math.max(0, sheet.maxUsedCol ?? Math.max(0, sheet.colCount - 1));
          controller.selectRange({
            start: { row: 0, col: 0 },
            end: { row: endRow, col: endCol },
          });
          return;
        }

        if (key === "c" && !isEditableInput && !e.shiftKey) {
          const nativeSel = window.getSelection();
          if (nativeSel && !nativeSel.isCollapsed && nativeSel.toString().length > 0) {
            // Preserve native drag-selected text copy verbatim.
            return;
          }
          if (controller.activeCell || controller.activeSheet) {
            e.preventDefault();
            e.stopPropagation();
            void controller.copySelectionToClipboard().then((ok) => {
              if (ok) flashCopied();
            });
          }
        }
      },
      [isActive, controller, flashCopied]
    );

    useImperativeHandle(
      ref,
      () => ({
        nextMatch: () => {
          if (hits.length > 0) setHitIndex((i) => (i + 1) % hits.length);
        },
        prevMatch: () => {
          if (hits.length > 0) setHitIndex((i) => (i - 1 + hits.length) % hits.length);
        },
        jumpToRow: (rowNum1Based: number) => {
          const row = Math.max(0, Math.floor(rowNum1Based) - 1);
          const col = controller.activeCell?.col ?? 0;
          controller.revealRange({ start: { row, col }, end: { row, col } });
        },
        getTotalRows: () => {
          return (
            controller.activeSheet?.rowCount ??
            sheets[activeSheetIndex]?.rowCount ??
            0
          );
        },
        save: async (saveAsPath?: string) => {
          const bytes = await controller.getXlsxBytes();
          if (!bytes) {
            throw new Error("Workbook is not ready to save yet.");
          }
          const bytesBase64 = bytesToBase64(bytes);
          const res = await saveXlsxBytes({ docId, bytesBase64, saveAsPath });
          baselineTurnRef.current = controller.undoTurnId;
          markDirty(false);
          return res;
        },
      }),
      [activeSheetIndex, controller, docId, hits.length, markDirty, sheets]
    );

    const sheetMeta = useMemo(() => {
      const sheet = controller.activeSheet;
      if (!sheet) return null;
      const rows = Math.max(0, (sheet.maxUsedRow ?? sheet.rowCount - 1) + 1);
      const cols = Math.max(0, (sheet.maxUsedCol ?? sheet.colCount - 1) + 1);
      const merges = sheet.mergedRanges?.length ?? 0;
      return {
        sheetCount: controller.sheets.length,
        rows,
        cols,
        merges,
      };
    }, [controller.activeSheet, controller.sheets.length]);

    const renderToolbar = useCallback(() => {
      return (
        <div className="folio-ok-xlsx-toolbar" role="toolbar" aria-label="Workbook toolbar">
          <div className="folio-ok-xlsx-toolbar-group">
            <span className={`folio-ok-xlsx-badge ${editMode ? "is-edit" : ""}`}>
              {editMode ? <Pencil size={12} strokeWidth={1.8} /> : <Eye size={12} strokeWidth={1.8} />}
              <span>{editMode ? "Editing" : "Read only"}</span>
            </span>
            {controller.activeCellAddress && (
              <span className="folio-ok-xlsx-cell-addr" aria-label="Active cell">
                {controller.activeCellAddress}
              </span>
            )}
            {sheetMeta && (
              <span className="folio-ok-xlsx-meta">
                {sheetMeta.sheetCount} {sheetMeta.sheetCount === 1 ? "sheet" : "sheets"} ·{" "}
                {sheetMeta.rows.toLocaleString()} rows · {sheetMeta.cols} cols
                {sheetMeta.merges > 0 ? ` · ${sheetMeta.merges} merged` : ""}
              </span>
            )}
            {dirty && editMode && (
              <span className="folio-ok-xlsx-meta">Unsaved changes</span>
            )}
          </div>
          <div className="folio-ok-xlsx-toolbar-group">
            {editMode && (
              <>
                <button
                  type="button"
                  className="folio-ok-xlsx-btn is-icon"
                  disabled={!controller.canUndo}
                  onClick={() => controller.undo()}
                  title="Undo (Cmd+Z)"
                  aria-label="Undo"
                >
                  <Undo2 size={13} strokeWidth={1.8} />
                </button>
                <button
                  type="button"
                  className="folio-ok-xlsx-btn is-icon"
                  disabled={!controller.canRedo}
                  onClick={() => controller.redo()}
                  title="Redo (Cmd+Shift+Z)"
                  aria-label="Redo"
                >
                  <Redo2 size={13} strokeWidth={1.8} />
                </button>
                <div className="folio-ok-xlsx-divider" aria-hidden="true" />
              </>
            )}
            <button
              type="button"
              className="folio-ok-xlsx-btn"
              onClick={() => void handleCopyButton()}
              title="Copy selection (Cmd+C)"
              aria-label="Copy selection"
            >
              {copiedFeedback ? (
                <Check size={13} strokeWidth={1.8} />
              ) : (
                <Copy size={13} strokeWidth={1.8} />
              )}
              <span>{copiedFeedback ? "Copied" : "Copy"}</span>
            </button>
            <div className="folio-ok-xlsx-divider" aria-hidden="true" />
            <button
              type="button"
              className="folio-ok-xlsx-btn is-icon"
              disabled={!controller.canZoomOut}
              onClick={() => controller.zoomOut()}
              title="Zoom out"
              aria-label="Zoom out"
            >
              <ZoomOut size={13} strokeWidth={1.8} />
            </button>
            <button
              type="button"
              className="folio-ok-xlsx-zoom-label"
              onClick={() => controller.setZoomScale(100)}
              title="Reset zoom to 100%"
              aria-label={`Zoom ${Math.round(controller.zoomScale)} percent, click to reset`}
            >
              {Math.round(controller.zoomScale)}%
            </button>
            <button
              type="button"
              className="folio-ok-xlsx-btn is-icon"
              disabled={!controller.canZoomIn}
              onClick={() => controller.zoomIn()}
              title="Zoom in"
              aria-label="Zoom in"
            >
              <ZoomIn size={13} strokeWidth={1.8} />
            </button>
          </div>
        </div>
      );
    }, [controller, copiedFeedback, dirty, editMode, handleCopyButton, sheetMeta]);

    return (
      <div
        ref={rootRef}
        className={`folio-ok-xlsx-root ${isDark ? "is-dark" : ""}`}
        tabIndex={-1}
        onKeyDownCapture={handleKeyDownCapture}
        onScrollCapture={(e) => {
          const target = e.target as HTMLElement | null;
          if (target && typeof target.scrollTop === "number") {
            onScrollTopChange(target.scrollTop);
          }
        }}
      >
        {loadingBytes && (
          <div className="folio-ok-xlsx-state">
            <FileSpreadsheet size={20} strokeWidth={1.6} />
            <strong>Loading workbook...</strong>
            <span>Reading local XLSX bytes offline.</span>
          </div>
        )}
        {!loadingBytes && loadError && (
          <div className="folio-ok-xlsx-state">
            <FileSpreadsheet size={20} strokeWidth={1.6} />
            <strong>Could not open workbook</strong>
            <p className="folio-ok-xlsx-error">{loadError}</p>
          </div>
        )}
        {!loadingBytes && !loadError && fileBuffer && (
          <>
            <div ref={stageRef} className="folio-ok-xlsx-stage">
              <XlsxViewer
                controller={controller}
                experimentalCanvas={false}
                isDark={isDark}
                rounded={false}
                height={stageHeight > 0 ? stageHeight : "100%"}
                selectionColor={isDark ? "#6b8eff" : "#3760f9"}
                selectionFillColor={
                  isDark ? "rgba(107, 142, 255, 0.16)" : "rgba(55, 96, 249, 0.10)"
                }
                selectionHeaderColor={
                  isDark ? "rgba(55, 96, 249, 0.28)" : "rgba(218, 217, 251, 0.7)"
                }
                enableContextMenu={true}
                allowResizeInReadOnly={true}
                toolbar={renderToolbar}
                loadingState={
                  <div className="folio-ok-xlsx-state">
                    <FileSpreadsheet size={20} strokeWidth={1.6} />
                    <strong>Preparing sheets...</strong>
                    <span>Initializing local spreadsheet engine.</span>
                  </div>
                }
                errorState={(err) => (
                  <div className="folio-ok-xlsx-state">
                    <FileSpreadsheet size={20} strokeWidth={1.6} />
                    <strong>Spreadsheet error</strong>
                    <p className="folio-ok-xlsx-error">{formatError(err)}</p>
                  </div>
                )}
              />
            </div>
            {controller.tabs.length > 0 && (
              <div
                className="folio-ok-xlsx-tabs"
                role="tablist"
                aria-label="Workbook sheets"
              >
                {controller.tabs.map((tab) => {
                  const selected = tab.index === controller.activeTabIndex;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      className={`folio-ok-xlsx-tab ${selected ? "is-active" : ""}`}
                      onClick={() => controller.setActiveTabIndex(tab.index)}
                      title={tab.name}
                    >
                      {tab.kind === "chartsheet" ? (
                        <BarChart3 size={12} strokeWidth={1.8} />
                      ) : (
                        <FileSpreadsheet size={12} strokeWidth={1.8} />
                      )}
                      <span>{tab.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    );
  }
);
