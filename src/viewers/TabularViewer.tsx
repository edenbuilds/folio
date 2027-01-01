import {
  forwardRef,
  useCallback,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { columnIndexToLabel, formatError, isNumericString } from "../lib/format";
import { readSheetPage, saveTabular } from "../lib/ipc";
import { compareCellValues, cycleMultiSort, type ColumnSort } from "../lib/sortFilter";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  FilterIcon,
  SearchIcon,
  SortNeutralIcon,
} from "../components/Icons";
import type { CellEdit, DocKind, SearchMatchState, SheetInfo, TabularViewerHandle } from "../types/document";

const PAGE_SIZE = 200;
const ROW_HEIGHT = 30;
const MAX_SORT_FILTER_ROWS = 20_000;

interface EditSnapshot {
  cellEdits: Record<string, string>; // key: `${sheetIndex}:${absRow}:${col}`
  addedRows: Record<number, string[][]>; // sheetIndex -> appended rows
  deletedRows: Record<number, number[]>; // sheetIndex -> sorted deleted absRow indices
  addedSheets: string[];
}

function emptySnapshot(): EditSnapshot {
  return {
    cellEdits: {},
    addedRows: {},
    deletedRows: {},
    addedSheets: [],
  };
}

function cloneSnapshot(snap: EditSnapshot): EditSnapshot {
  return {
    cellEdits: { ...snap.cellEdits },
    addedRows: Object.fromEntries(
      Object.entries(snap.addedRows).map(([k, rows]) => [k, rows.map((r) => [...r])])
    ),
    deletedRows: Object.fromEntries(
      Object.entries(snap.deletedRows).map(([k, arr]) => [k, [...arr]])
    ),
    addedSheets: [...snap.addedSheets],
  };
}

function isSnapshotDirty(snap: EditSnapshot): boolean {
  if (Object.keys(snap.cellEdits).length > 0) return true;
  if (snap.addedSheets.length > 0) return true;
  if (Object.values(snap.addedRows).some((rows) => rows.length > 0)) return true;
  if (Object.values(snap.deletedRows).some((rows) => rows.length > 0)) return true;
  return false;
}

interface SelectedCell {
  absRow: number; // 0 = header row, >=1 = data rows
  col: number;
}

interface Props {
  docId: string;
  docKind: DocKind;
  sheets: SheetInfo[];
  activeSheetIndex: number;
  sheetOrder?: number[];
  onSheetOrderChange?: (order: number[]) => void;
  onSelectSheet: (index: number) => void;
  searchQuery: string;
  zoomPercent: number;
  onMatchStateChange: (state: SearchMatchState) => void;
  editMode: boolean;
  isActive?: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onScrollTopChange: (scrollTop: number) => void;
}

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q || !text) return text;
  const lower = text.toLowerCase();
  const qLower = q.toLowerCase();
  const idx = lower.indexOf(qLower);
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="folio-find">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export const TabularViewer = forwardRef<TabularViewerHandle, Props>(function TabularViewer(
  {
    docId,
    docKind,
    sheets,
    activeSheetIndex,
    sheetOrder,
    onSheetOrderChange,
    onSelectSheet,
    searchQuery,
    zoomPercent,
    onMatchStateChange,
    editMode,
    isActive = true,
    onDirtyChange,
    onScrollTopChange,
  },
  ref
) {
  const [headers, setHeaders] = useState<string[]>([]);
  const [colCount, setColCount] = useState(0);
  const [matchedRows, setMatchedRows] = useState(0);
  const [totalRows, setTotalRows] = useState(0);
  const [pages, setPages] = useState<Map<number, string[][]>>(() => new Map());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [snap, setSnap] = useState<EditSnapshot>(() => emptySnapshot());
  const [undoStack, setUndoStack] = useState<EditSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<EditSnapshot[]>([]);
  const [selected, setSelected] = useState<SelectedCell | null>(null);
  const [editingCell, setEditingCell] = useState<SelectedCell | null>(null);
  const [draftValue, setDraftValue] = useState("");
  const [newSheetName, setNewSheetName] = useState("");
  const [addingSheet, setAddingSheet] = useState(false);
  const [sheetDrag, setSheetDrag] = useState<{
    fromIdx: number;
    overIdx: number;
    side: "before" | "after";
  } | null>(null);

  const [hits, setHits] = useState<SelectedCell[]>([]);
  const [hitIndex, setHitIndex] = useState(0);
  const [sorts, setSorts] = useState<ColumnSort[]>([]);
  const [quickFilter, setQuickFilter] = useState("");
  const [showColFilters, setShowColFilters] = useState(false);
  const [colFilters, setColFilters] = useState<Record<number, string>>({});
  const [loadingAllPages, setLoadingAllPages] = useState(false);
  const resetScroll = useEffectEvent(() => onScrollTopChange(0));
  const inFlight = useRef<Set<number>>(new Set());
  const genRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inlineInputRef = useRef<HTMLInputElement>(null);

  const isVirtualAddedSheet = activeSheetIndex >= sheets.length;

  const allSheets = useMemo<SheetInfo[]>(() => {
    const extras = snap.addedSheets.map((name, i) => ({
      index: sheets.length + i,
      name,
      rowCount: (snap.addedRows[sheets.length + i] ?? []).length,
      colCount: Math.max(colCount, 6),
      hidden: false,
      hasHeader: true,
      frozenRows: 1,
    }));
    const combined = [...sheets, ...extras];
    if (!sheetOrder || sheetOrder.length === 0) return combined;
    const byIdx = new Map(combined.map((s) => [s.index, s]));
    const ordered: SheetInfo[] = [];
    for (const idx of sheetOrder) {
      const sheet = byIdx.get(idx);
      if (sheet) {
        ordered.push(sheet);
        byIdx.delete(idx);
      }
    }
    for (const remaining of byIdx.values()) {
      ordered.push(remaining);
    }
    return ordered;
  }, [sheets, snap.addedSheets, snap.addedRows, colCount, sheetOrder]);

  useEffect(() => {
    onDirtyChange(isSnapshotDirty(snap) || editingCell !== null);
  }, [snap, editingCell, onDirtyChange]);

  const loadPage = useCallback(
    async (pageIdx: number, gen: number, isReset = false) => {
      if (activeSheetIndex >= sheets.length) {
        setHeaders(Array.from({ length: 6 }, (_, i) => columnIndexToLabel(i)));
        setColCount(6);
        setMatchedRows(0);
        setTotalRows(0);
        setPages(new Map());
        return;
      }
      if (!isReset && inFlight.current.has(pageIdx)) {
        return;
      }
      inFlight.current.add(pageIdx);
      try {
        const res = await readSheetPage({
          docId,
          sheetIndex: activeSheetIndex,
          offset: pageIdx * PAGE_SIZE,
          limit: PAGE_SIZE,
        });
        if (gen !== genRef.current) return;
        setError(null);
        setHeaders(res.headers);
        setColCount(res.colCount);
        setMatchedRows(res.matchedRows);
        setTotalRows(res.totalRows);
        setPages((prev) => {
          const next = isReset ? new Map<number, string[][]>() : new Map(prev);
          next.set(pageIdx, res.rows);
          return next;
        });
      } catch (err) {
        if (gen !== genRef.current) return;
        setError(formatError(err));
      } finally {
        if (gen === genRef.current) {
          inFlight.current.delete(pageIdx);
        }
      }
    },
    [docId, activeSheetIndex, sheets.length]
  );

  useEffect(() => {
    genRef.current += 1;
    const currentGen = genRef.current;
    inFlight.current.clear();
    setPages(new Map());
    setError(null);
    setSelected(null);
    setEditingCell(null);
    setSorts([]);
    setQuickFilter("");
    setShowColFilters(false);
    setColFilters({});
    setLoadingAllPages(false);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    resetScroll();
    void loadPage(0, currentGen, true);
  }, [docId, activeSheetIndex, loadPage]);

  const deletedSet = useMemo(
    () => new Set(snap.deletedRows[activeSheetIndex] ?? []),
    [snap.deletedRows, activeSheetIndex]
  );

  const extraRows = useMemo(
    () => snap.addedRows[activeSheetIndex] ?? [],
    [snap.addedRows, activeSheetIndex]
  );

  const displayCols = Math.max(colCount, headers.length, 1);

  const activeColFilterEntries = useMemo(
    () =>
      Object.entries(colFilters)
        .map(([colStr, val]) => [Number(colStr), val.trim().toLowerCase()] as const)
        .filter(([, val]) => val.length > 0),
    [colFilters]
  );

  const normalizedQuickFilter = quickFilter.trim().toLowerCase();
  const hasFilters = normalizedQuickFilter.length > 0 || activeColFilterEntries.length > 0;
  const hasActiveFilterOrSort = hasFilters || sorts.length > 0;

  // Load all pages when user sorts or filters a multi-page sheet so operations cover real data.
  useEffect(() => {
    if (!hasActiveFilterOrSort || isVirtualAddedSheet || matchedRows <= PAGE_SIZE) {
      setLoadingAllPages(false);
      return;
    }
    const maxRowsToLoad = Math.min(matchedRows, MAX_SORT_FILTER_ROWS);
    const totalPagesNeeded = Math.ceil(maxRowsToLoad / PAGE_SIZE);
    const missing: number[] = [];
    for (let p = 0; p < totalPagesNeeded; p++) {
      if (!pages.has(p) && !inFlight.current.has(p)) {
        missing.push(p);
      }
    }
    if (missing.length === 0) {
      setLoadingAllPages(false);
      return;
    }
    const currentGen = genRef.current;
    let cancelled = false;
    setLoadingAllPages(true);
    const loadMissing = async () => {
      for (let i = 0; i < missing.length; i += 4) {
        if (cancelled || genRef.current !== currentGen) return;
        const batch = missing.slice(i, i + 4);
        await Promise.all(batch.map((p) => loadPage(p, currentGen)));
      }
      if (!cancelled && genRef.current === currentGen) {
        setLoadingAllPages(false);
      }
    };
    void loadMissing();
    return () => {
      cancelled = true;
    };
  }, [hasActiveFilterOrSort, isVirtualAddedSheet, matchedRows, pages, loadPage]);

  const getCellValue = useCallback(
    (absRow: number, col: number): string => {
      const key = `${activeSheetIndex}:${absRow}:${col}`;
      if (key in snap.cellEdits) {
        return snap.cellEdits[key];
      }
      if (absRow === 0) {
        return headers[col] ?? "";
      }
      const dataIdx = absRow - 1;
      if (!isVirtualAddedSheet && dataIdx < matchedRows) {
        const page = pages.get(Math.floor(dataIdx / PAGE_SIZE));
        const row = page?.[dataIdx % PAGE_SIZE];
        return row?.[col] ?? "";
      }
      const extraIdx = isVirtualAddedSheet ? dataIdx : dataIdx - matchedRows;
      return extraRows[extraIdx]?.[col] ?? "";
    },
    [activeSheetIndex, snap.cellEdits, headers, isVirtualAddedSheet, matchedRows, pages, extraRows]
  );

  const allSourceAbsRows = useMemo(() => {
    const list: number[] = [];
    if (!isVirtualAddedSheet) {
      for (let i = 0; i < matchedRows; i++) {
        const absRow = i + 1;
        if (!deletedSet.has(absRow)) list.push(absRow);
      }
    }
    const baseMax = isVirtualAddedSheet ? 0 : matchedRows;
    for (let i = 0; i < extraRows.length; i++) {
      list.push(baseMax + i + 1);
    }
    return list;
  }, [isVirtualAddedSheet, matchedRows, deletedSet, extraRows.length]);

  const totalSourceRows = allSourceAbsRows.length;

  const displayedAbsRows = useMemo(() => {
    let rows = allSourceAbsRows;

    if (hasFilters) {
      rows = rows.filter((absRow) => {
        if (normalizedQuickFilter) {
          let found = false;
          for (let c = 0; c < displayCols; c++) {
            const val = getCellValue(absRow, c);
            if (val.toLowerCase().includes(normalizedQuickFilter)) {
              found = true;
              break;
            }
          }
          if (!found) return false;
        }
        for (const [col, q] of activeColFilterEntries) {
          const val = getCellValue(absRow, col);
          if (!val.toLowerCase().includes(q)) return false;
        }
        return true;
      });
    }

    if (sorts.length > 0) {
      const sorted = [...rows];
      sorted.sort((absA, absB) => {
        for (const s of sorts) {
          const cmp = compareCellValues(getCellValue(absA, s.col), getCellValue(absB, s.col), s.dir);
          if (cmp !== 0) return cmp;
        }
        return absA - absB;
      });
      return sorted;
    }

    return rows;
  }, [
    allSourceAbsRows,
    hasFilters,
    normalizedQuickFilter,
    activeColFilterEntries,
    displayCols,
    getCellValue,
    sorts,
  ]);

  const totalVisibleRows = displayedAbsRows.length;

  const rowVirtualizer = useVirtualizer({
    count: totalVisibleRows,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 20,
  });

  const virtualItems = rowVirtualizer.getVirtualItems();

  useEffect(() => {
    if (virtualItems.length === 0 || isVirtualAddedSheet) return;
    const currentGen = genRef.current;
    const baseMax = matchedRows;
    const firstVis = virtualItems[0].index;
    const lastVis = Math.min(virtualItems[virtualItems.length - 1].index, displayedAbsRows.length - 1);
    const pagesNeeded = new Set<number>();
    for (let v = firstVis; v <= lastVis; v++) {
      const absRow = displayedAbsRows[v];
      if (absRow >= 1 && absRow <= baseMax) {
        pagesNeeded.add(Math.floor((absRow - 1) / PAGE_SIZE));
      }
    }
    for (const p of pagesNeeded) {
      if (!pages.has(p) && !inFlight.current.has(p)) {
        void loadPage(p, currentGen);
      }
    }
  }, [virtualItems, pages, loadPage, isVirtualAddedSheet, displayedAbsRows, matchedRows]);

  // Search unfiltered pages. Filtered offsets are not absolute row numbers
  // and would send edits to a different cell after Find.
  useEffect(() => {
    const query = searchQuery.trim().toLowerCase();
    setHits([]);
    setHitIndex(0);
    if (!query) return;
    let cancelled = false;
    const find = async () => {
      const matches: SelectedCell[] = [];
      const scan = (row: string[], absRow: number) => {
        if (deletedSet.has(absRow)) return;
        for (let col = 0; col < displayCols; col++) {
          const value = snap.cellEdits[`${activeSheetIndex}:${absRow}:${col}`] ?? row[col];
          if (value?.toLowerCase().includes(query)) matches.push({ absRow, col });
        }
      };
      scan(headers, 0);
      for (let offset = 0; offset < totalRows; offset += 500) {
        const page = await readSheetPage({ docId, sheetIndex: activeSheetIndex, offset, limit: 500 });
        if (cancelled) return;
        page.rows.forEach((row, i) => scan(row, offset + i + 1));
      }
      extraRows.forEach((row, i) => scan(row, totalRows + i + 1));
      if (!cancelled) setHits(matches);
    };
    const timer = setTimeout(() => void find().catch((err) => {
      if (!cancelled) setError(formatError(err));
    }), 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [docId, activeSheetIndex, searchQuery, totalRows, headers, displayCols, deletedSet, extraRows, snap.cellEdits]);

  useEffect(() => {
    const hit = hits[hitIndex];
    onMatchStateChange({ currentMatch: hit ? hitIndex + 1 : 0, totalMatches: hits.length });
    if (!hit || !isActive) return;
    setSelected(hit);
    const row = hit.absRow === 0 ? -1 : displayedAbsRows.indexOf(hit.absRow);
    if (row >= 0) rowVirtualizer.scrollToIndex(row, { align: "center" });
    else if (hit.absRow === 0 && scrollRef.current) scrollRef.current.scrollTop = 0;
    const header = scrollRef.current?.querySelector(".tabular-header");
    header?.children[hit.col + 1]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [hits, hitIndex, isActive, onMatchStateChange, displayedAbsRows, rowVirtualizer]);

  const pushSnapshot = useCallback(
    (updater: (next: EditSnapshot) => void) => {
      setSnap((prev) => {
        setUndoStack((u) => [...u.slice(-49), cloneSnapshot(prev)]);
        setRedoStack([]);
        const next = cloneSnapshot(prev);
        updater(next);
        return next;
      });
    },
    []
  );

  const commitCellEdit = useCallback(
    (cell: SelectedCell, nextVal: string) => {
      const currentVal = getCellValue(cell.absRow, cell.col);
      setEditingCell(null);
      if (currentVal === nextVal) return;
      pushSnapshot((next) => {
        const extra = next.addedRows[activeSheetIndex]?.[cell.absRow - totalRows - 1];
        if (extra) extra[cell.col] = nextVal;
        else next.cellEdits[`${activeSheetIndex}:${cell.absRow}:${cell.col}`] = nextVal;
      });
    },
    [activeSheetIndex, getCellValue, pushSnapshot, totalRows]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r.slice(-49), cloneSnapshot(snap)]);
      setSnap(last);
      return prev.slice(0, -1);
    });
  }, [snap]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setUndoStack((u) => [...u.slice(-49), cloneSnapshot(snap)]);
      setSnap(last);
      return prev.slice(0, -1);
    });
  }, [snap]);

  const startEditing = useCallback(
    (cell: SelectedCell) => {
      if (!editMode) return;
      setSelected(cell);
      setEditingCell(cell);
      setDraftValue(getCellValue(cell.absRow, cell.col));
      requestAnimationFrame(() => inlineInputRef.current?.focus());
    },
    [editMode, getCellValue]
  );

  const handleAddRow = () => {
    pushSnapshot((next) => {
      const rows = next.addedRows[activeSheetIndex] ?? [];
      rows.push(Array.from({ length: displayCols }, () => ""));
      next.addedRows[activeSheetIndex] = rows;
    });
    const newAbsRow = (isVirtualAddedSheet ? 0 : matchedRows) + extraRows.length + 1;
    setSelected({ absRow: newAbsRow, col: 0 });
    requestAnimationFrame(() => {
      rowVirtualizer.scrollToIndex(Math.max(0, totalVisibleRows));
    });
  };

  const handleDeleteRow = () => {
    if (!selected || selected.absRow === 0) return;
    const targetAbsRow = selected.absRow;
    pushSnapshot((next) => {
      const baseMax = isVirtualAddedSheet ? 0 : matchedRows;
      if (targetAbsRow > baseMax) {
        const extraIdx = targetAbsRow - baseMax - 1;
        const arr = next.addedRows[activeSheetIndex] ?? [];
        arr.splice(extraIdx, 1);
        next.addedRows[activeSheetIndex] = arr;
      } else {
        const del = new Set(next.deletedRows[activeSheetIndex] ?? []);
        del.add(targetAbsRow);
        next.deletedRows[activeSheetIndex] = Array.from(del).sort((a, b) => a - b);
      }
    });
    setSelected(null);
  };

  const handleAddSheet = () => {
    const trimmed = newSheetName.trim();
    if (!trimmed) return;
    if (allSheets.some((s) => s.name.toLowerCase() === trimmed.toLowerCase())) {
      setError(`Sheet "${trimmed}" already exists.`);
      return;
    }
    const newIndex = allSheets.length;
    pushSnapshot((next) => {
      next.addedSheets.push(trimmed);
    });
    setNewSheetName("");
    setAddingSheet(false);
    onSelectSheet(newIndex);
  };

  const scrollCellIntoView = useCallback(
    (visIdx: number, col: number) => {
      const viewport = scrollRef.current;
      if (visIdx < 0) {
        if (viewport) viewport.scrollTop = 0;
      } else {
        rowVirtualizer.scrollToIndex(visIdx, { align: "auto" });
      }
      const header = viewport?.querySelector(".tabular-header");
      const cellEl = header?.children[col + 1] as HTMLElement | undefined;
      if (viewport && cellEl) {
        const stickyRowNumWidth = 60;
        const cellLeft = cellEl.offsetLeft;
        const cellRight = cellLeft + cellEl.offsetWidth;
        const visLeft = viewport.scrollLeft + stickyRowNumWidth;
        const visRight = viewport.scrollLeft + viewport.clientWidth;
        if (cellLeft < visLeft) {
          viewport.scrollLeft = Math.max(0, cellLeft - stickyRowNumWidth);
        } else if (cellRight > visRight) {
          viewport.scrollLeft = cellRight - viewport.clientWidth;
        }
      }
    },
    [rowVirtualizer]
  );

  useEffect(() => {
    if (!isActive || editingCell) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (editMode && mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (editMode && selected && (e.key === "Enter" || e.key === "F2")) {
        e.preventDefault();
        startEditing(selected);
        return;
      }

      const key = e.key;
      const isNavKey =
        key === "ArrowUp" ||
        key === "ArrowDown" ||
        key === "ArrowLeft" ||
        key === "ArrowRight" ||
        key === "Tab" ||
        key === "Home" ||
        key === "End" ||
        key === "PageUp" ||
        key === "PageDown";
      if (!isNavKey) return;
      if (e.altKey) return;
      if (key === "Tab" && mod) return;
      if (
        mod &&
        key !== "Home" &&
        key !== "End"
      ) {
        return;
      }

      e.preventDefault();
      if (!selected) {
        setSelected({ absRow: 0, col: 0 });
        scrollCellIntoView(-1, 0);
        return;
      }

      const maxVis = totalVisibleRows - 1;
      const maxCol = Math.max(0, displayCols - 1);
      const curVis = selected.absRow === 0 ? -1 : displayedAbsRows.indexOf(selected.absRow);
      let nextVis = Math.max(-1, Math.min(maxVis, curVis));
      let nextCol = Math.max(0, Math.min(maxCol, selected.col));

      if (key === "ArrowUp") {
        nextVis = Math.max(-1, nextVis - 1);
      } else if (key === "ArrowDown") {
        nextVis = Math.min(maxVis, nextVis + 1);
      } else if (key === "ArrowLeft") {
        nextCol = Math.max(0, nextCol - 1);
      } else if (key === "ArrowRight") {
        nextCol = Math.min(maxCol, nextCol + 1);
      } else if (key === "Tab") {
        if (e.shiftKey) {
          if (nextCol > 0) nextCol -= 1;
          else if (nextVis > -1) {
            nextVis -= 1;
            nextCol = maxCol;
          }
        } else {
          if (nextCol < maxCol) nextCol += 1;
          else if (nextVis < maxVis) {
            nextVis += 1;
            nextCol = 0;
          }
        }
      } else if (key === "Home") {
        nextCol = 0;
        if (mod) nextVis = -1;
      } else if (key === "End") {
        nextCol = maxCol;
        if (mod) nextVis = maxVis;
      } else if (key === "PageDown") {
        nextVis = Math.min(maxVis, nextVis + 20);
      } else if (key === "PageUp") {
        nextVis = Math.max(-1, nextVis - 20);
      }

      const nextAbsRow = nextVis < 0 ? 0 : (displayedAbsRows[nextVis] ?? 0);

      setSelected({ absRow: nextAbsRow, col: nextCol });
      scrollCellIntoView(nextVis, nextCol);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isActive,
    editMode,
    editingCell,
    selected,
    displayCols,
    totalVisibleRows,
    displayedAbsRows,
    handleUndo,
    handleRedo,
    startEditing,
    scrollCellIntoView,
  ]);

  useEffect(() => {
    if (!isActive || editingCell || !selected) return;
    const onCopy = (e: ClipboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        return;
      }
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().length > 0) {
        return;
      }
      const val = getCellValue(selected.absRow, selected.col);
      if (e.clipboardData) {
        e.clipboardData.setData("text/plain", val);
        e.preventDefault();
      }
    };
    document.addEventListener("copy", onCopy);
    return () => document.removeEventListener("copy", onCopy);
  }, [isActive, editingCell, selected, getCellValue]);

  useImperativeHandle(
    ref,
    () => ({
      nextMatch: () => setHitIndex((i) => hits.length ? (i + 1) % hits.length : 0),
      prevMatch: () => setHitIndex((i) => hits.length ? (i - 1 + hits.length) % hits.length : 0),
      save: async (saveAsPath?: string) => {
        // A native shortcut can arrive before the inline input blurs.
        const pending = cloneSnapshot(snap);
        if (editingCell) {
          const { absRow, col } = editingCell;
          const extra = pending.addedRows[activeSheetIndex]?.[absRow - totalRows - 1];
          if (extra) extra[col] = draftValue;
          else pending.cellEdits[`${activeSheetIndex}:${absRow}:${col}`] = draftValue;
        }
        setSaving(true);
        setError(null);
        try {
          if (docKind === "csv" || docKind === "tsv") {
            // Load full dataset cleanly for CSV/TSV atomic rewrite.
            const fullRows: string[][] = [];
            const firstPage = await readSheetPage({
              docId,
              sheetIndex: 0,
              offset: 0,
              limit: PAGE_SIZE,
            });
            if (firstPage.headers.length || "0:0:0" in pending.cellEdits) {
              const header = firstPage.headers.length ? firstPage.headers : [""];
              fullRows.push(header.map((h, c) => pending.cellEdits[`0:0:${c}`] ?? h));
            }
            const total = firstPage.totalRows;
            const deleted = new Set(pending.deletedRows[0] ?? []);
            const appendRowIfNotDeleted = (absRow: number, row: string[]) => {
              if (deleted.has(absRow)) return;
              fullRows.push(
                row.map((val, c) => {
                  const key = `0:${absRow}:${c}`;
                  return key in pending.cellEdits ? pending.cellEdits[key] : val;
                })
              );
            };
            firstPage.rows.forEach((r, idx) => appendRowIfNotDeleted(idx + 1, r));
            for (let offset = PAGE_SIZE; offset < total; offset += PAGE_SIZE) {
              const p = await readSheetPage({
                docId,
                sheetIndex: 0,
                offset,
                limit: PAGE_SIZE,
              });
              p.rows.forEach((r, idx) => appendRowIfNotDeleted(offset + idx + 1, r));
            }
            for (const row of pending.addedRows[0] ?? []) fullRows.push(row);
            const res = await saveTabular({
              docId,
              sheetIndex: 0,
              edits: [],
              fullRowsIfCsv: fullRows,
              saveAsPath,
            });
            return res;
          }

          // Spreadsheet (XLSX / ODS / XLS) round-trip edits.
          const edits: CellEdit[] = [];
          for (const [key, value] of Object.entries(pending.cellEdits)) {
            const [sStr, rStr, cStr] = key.split(":");
            edits.push({ sheetIndex: Number(sStr), row: Number(rStr), col: Number(cStr), value });
          }
          const deletedRows: [number, number][] = [];
          for (const [sStr, rows] of Object.entries(pending.deletedRows)) {
            for (const row of rows) deletedRows.push([Number(sStr), row]);
          }
          const addedRows: [number, string[]][] = [];
          for (const [sStr, rows] of Object.entries(pending.addedRows)) {
            for (const row of rows) addedRows.push([Number(sStr), row]);
          }
          const res = await saveTabular({
            docId,
            sheetIndex: activeSheetIndex,
            edits,
            addedSheets: pending.addedSheets.length > 0 ? pending.addedSheets : undefined,
            deletedRows: deletedRows.length > 0 ? deletedRows : undefined,
            addedRows: addedRows.length > 0 ? addedRows : undefined,
            saveAsPath,
          });
          return res;
        } catch (err) {
          setError(formatError(err));
          return null;
        } finally {
          setSaving(false);
        }
      },
      jumpToRow: (rowNum1Based: number) => {
        if (totalVisibleRows <= 0) return;
        const clamped = Math.min(totalVisibleRows - 1, Math.max(0, rowNum1Based - 1));
        rowVirtualizer.scrollToIndex(clamped, { align: "start" });
        const absRow = displayedAbsRows[clamped] ?? 1;
        setSelected({ absRow, col: 0 });
      },
      getTotalRows: () => totalVisibleRows,
    }),
    [docId, docKind, activeSheetIndex, snap, editingCell, draftValue, hits.length, totalVisibleRows, rowVirtualizer, displayedAbsRows, totalRows]
  );

  const selectedAddress = selected
    ? `${columnIndexToLabel(selected.col)}${selected.absRow + 1}`
    : "--";
  const formulaBarValue = selected ? getCellValue(selected.absRow, selected.col) : "";

  const handleFormulaKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!selected) return;
    if (e.key === "Enter") {
      commitCellEdit(selected, e.currentTarget.value);
      e.currentTarget.blur();
    } else if (e.key === "Escape") {
      setDraftValue(getCellValue(selected.absRow, selected.col));
      e.currentTarget.blur();
    }
  };

  return (
    <div className="tabular-shell">
      {editMode && (
        <div className="editor-toolbar">
          <span className="cell-address-pill">{selectedAddress}</span>
          <input
            className="formula-bar-input"
            aria-label="Cell value or formula"
            placeholder={selected ? "Enter value or =FORMULA..." : "Select a cell to edit"}
            disabled={!selected}
            value={
              selected
                ? editingCell &&
                  editingCell.absRow === selected.absRow &&
                  editingCell.col === selected.col
                  ? draftValue
                  : formulaBarValue
                : ""
            }
            onChange={(e) => {
              if (!selected) return;
              setEditingCell(selected);
              setDraftValue(e.target.value);
            }}
            onBlur={(e) => {
              if (
                selected &&
                editingCell &&
                editingCell.absRow === selected.absRow &&
                editingCell.col === selected.col
              ) {
                commitCellEdit(selected, e.currentTarget.value);
              }
            }}
            onKeyDown={handleFormulaKeyDown}
          />
          <span className="toolbar-divider" />
          <button className="mac-btn pill-tool" type="button" onClick={handleAddRow}>
            + Row
          </button>
          <button
            className="mac-btn pill-tool"
            type="button"
            disabled={!selected || selected.absRow === 0}
            onClick={handleDeleteRow}
          >
            Delete Row
          </button>
          {docKind === "spreadsheet" && (
            <>
              {addingSheet ? (
                <span className="inline-add-sheet">
                  <input
                    className="mac-search compact"
                    placeholder="Sheet name"
                    value={newSheetName}
                    onChange={(e) => setNewSheetName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleAddSheet();
                      if (e.key === "Escape") setAddingSheet(false);
                    }}
                    autoFocus
                  />
                  <button className="mac-btn pill-tool primary" type="button" onClick={handleAddSheet}>
                    Add
                  </button>
                </span>
              ) : (
                <button
                  className="mac-btn pill-tool"
                  type="button"
                  onClick={() => setAddingSheet(true)}
                >
                  + Sheet
                </button>
              )}
            </>
          )}
          <span className="toolbar-divider" />
          <button
            className="mac-btn pill-tool"
            type="button"
            disabled={undoStack.length === 0}
            onClick={handleUndo}
          >
            Undo
          </button>
          <button
            className="mac-btn pill-tool"
            type="button"
            disabled={redoStack.length === 0}
            onClick={handleRedo}
          >
            Redo
          </button>
          {saving && <span className="status-pill">Saving...</span>}
        </div>
      )}

      {error && <div className="viewer-inline-error">{error}</div>}

      <div className="tabular-filter-bar" role="region" aria-label="Filter and sort controls">
        <div className="tabular-quick-search">
          <SearchIcon size={13} />
          <input
            type="text"
            className="tabular-filter-input"
            aria-label="Quick filter rows across all columns"
            placeholder="Quick filter across all columns..."
            value={quickFilter}
            onChange={(e) => setQuickFilter(e.target.value)}
          />
          {quickFilter && (
            <button
              type="button"
              className="tabular-input-clear"
              aria-label="Clear quick filter"
              onClick={() => setQuickFilter("")}
            >
              <CloseIcon size={11} />
            </button>
          )}
        </div>
        <button
          type="button"
          className={`mac-btn pill-tool tabular-col-filter-toggle ${showColFilters ? "active" : ""}`}
          aria-pressed={showColFilters}
          onClick={() => setShowColFilters((v) => !v)}
          title="Show per-column filter inputs"
        >
          <FilterIcon size={12} />
          <span>Column Filters</span>
          {activeColFilterEntries.length > 0 && (
            <span className="tabular-filter-badge">{activeColFilterEntries.length}</span>
          )}
        </button>
        {hasActiveFilterOrSort && (
          <button
            type="button"
            className="mac-btn pill-tool"
            onClick={() => {
              setQuickFilter("");
              setColFilters({});
              setSorts([]);
            }}
          >
            Clear
          </button>
        )}
        <span className="toolbar-spacer" />
        {loadingAllPages && <span className="status-pill">Indexing rows...</span>}
        <span className="status-pill tabular-count-pill" role="status">
          Showing {totalVisibleRows.toLocaleString()} of {totalSourceRows.toLocaleString()} rows
        </span>
      </div>

      <div
        className="tabular-viewport"
        style={{ zoom: zoomPercent / 100 }}
        ref={scrollRef}
        onScroll={(e) => onScrollTopChange(e.currentTarget.scrollTop)}
      >
        <div
          className="tabular-sticky-head"
          style={{ minWidth: `${60 + displayCols * 124}px`, width: "100%" }}
        >
          <div
            className="tabular-header"
            style={{ gridTemplateColumns: `60px repeat(${displayCols}, minmax(124px, 1fr))` }}
          >
            <div className="cell row-num">#</div>
            {Array.from({ length: displayCols }, (_, c) => {
              const val = getCellValue(0, c) || columnIndexToLabel(c);
              const isSel = selected?.absRow === 0 && selected?.col === c;
              const isEdit = editingCell?.absRow === 0 && editingCell?.col === c;
              const sortIdx = sorts.findIndex((s) => s.col === c);
              const sortState = sortIdx >= 0 ? sorts[sortIdx] : null;
              const ariaSort = sortState
                ? sortState.dir === "asc"
                  ? "ascending"
                  : "descending"
                : "none";
              return (
                <div
                  className={`cell tabular-header-cell ${isSel ? "cell-selected" : ""} ${sortState ? "is-sorted" : ""}`}
                  key={c}
                  aria-sort={ariaSort}
                  title={`Click to sort "${val}" (Shift+Click for multi-column sort)`}
                  onClick={(e) => {
                    if (isEdit || (e.target instanceof HTMLElement && e.target.tagName === "INPUT")) {
                      return;
                    }
                    setSelected({ absRow: 0, col: c });
                    setSorts((prev) => cycleMultiSort(prev, c, e.shiftKey));
                  }}
                  onDoubleClick={() => startEditing({ absRow: 0, col: c })}
                >
                  {isEdit ? (
                    <input
                      ref={inlineInputRef}
                      className="cell-inline-input"
                      value={draftValue}
                      onChange={(e) => setDraftValue(e.target.value)}
                      onBlur={() => commitCellEdit({ absRow: 0, col: c }, draftValue)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitCellEdit({ absRow: 0, col: c }, draftValue);
                        if (e.key === "Escape") setEditingCell(null);
                      }}
                    />
                  ) : (
                    <span className="tabular-header-inner">
                      <span className="tabular-header-text">{highlightMatch(val, searchQuery)}</span>
                      <span className={`tabular-sort-indicator ${sortState ? "is-active" : ""}`} aria-hidden="true">
                        {sortState && sorts.length > 1 && (
                          <span className="tabular-sort-rank">{sortIdx + 1}</span>
                        )}
                        {sortState ? (
                          sortState.dir === "asc" ? (
                            <ChevronUpIcon size={11} />
                          ) : (
                            <ChevronDownIcon size={11} />
                          )
                        ) : (
                          <SortNeutralIcon size={11} />
                        )}
                      </span>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          {showColFilters && (
            <div
              className="tabular-filter-row"
              style={{ gridTemplateColumns: `60px repeat(${displayCols}, minmax(124px, 1fr))` }}
            >
              <div className="cell row-num tabular-filter-corner" aria-hidden="true">
                <FilterIcon size={11} />
              </div>
              {Array.from({ length: displayCols }, (_, c) => {
                const colLabel = getCellValue(0, c) || columnIndexToLabel(c);
                const val = colFilters[c] ?? "";
                return (
                  <div className="cell tabular-col-filter-cell" key={c}>
                    <input
                      type="text"
                      className="tabular-col-filter-input"
                      aria-label={`Filter column ${colLabel}`}
                      placeholder={`Filter...`}
                      value={val}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setColFilters((prev) => ({ ...prev, [c]: nextVal }));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          setColFilters((prev) => ({ ...prev, [c]: "" }));
                        }
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {pages.has(0) && !colCount && !totalSourceRows && !isSnapshotDirty(snap) && (
          <div className="empty-document">
            <h2>This sheet is empty</h2>
            {editMode ? (
              <button className="mac-btn primary" type="button" onClick={() => startEditing({ absRow: 0, col: 0 })}>
                Edit first cell
              </button>
            ) : <p>Press Cmd+E to add a column heading or a row.</p>}
          </div>
        )}
        {totalSourceRows > 0 && totalVisibleRows === 0 && (
          <div className="tabular-empty-filter">
            <p>No rows match the active filters.</p>
            <button
              type="button"
              className="mac-btn pill-tool"
              onClick={() => {
                setQuickFilter("");
                setColFilters({});
              }}
            >
              Clear filters
            </button>
          </div>
        )}
        <div
          className="tabular-body"
          data-doc-select-root="true"
          style={{
            height: rowVirtualizer.getTotalSize(),
            position: "relative",
            minWidth: `${60 + displayCols * 124}px`,
            width: "100%",
          }}
        >
          {virtualItems.map((item) => {
            const absRow = displayedAbsRows[item.index];
            const baseMax = isVirtualAddedSheet ? 0 : matchedRows;
            const isExtra = absRow > baseMax;

            return (
              <div
                key={absRow}
                className={`tabular-row ${isExtra ? "tabular-row-added" : ""}`}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: item.size,
                  transform: `translateY(${item.start}px)`,
                  gridTemplateColumns: `60px repeat(${displayCols}, minmax(124px, 1fr))`,
                }}
              >
                <div className="cell row-num">{absRow}</div>
                {Array.from({ length: displayCols }, (_, c) => {
                  const val = getCellValue(absRow, c);
                  const numeric = isNumericString(val);
                  const isSel = selected?.absRow === absRow && selected?.col === c;
                  const isEdit = editingCell?.absRow === absRow && editingCell?.col === c;
                  const edited = `${activeSheetIndex}:${absRow}:${c}` in snap.cellEdits;
                  return (
                    <div
                      className={`cell ${numeric ? "cell-num" : ""} ${isSel ? "cell-selected" : ""} ${
                        edited ? "cell-edited" : ""
                      }`}
                      key={c}
                      title={val}
                      onClick={() => setSelected({ absRow, col: c })}
                      onContextMenu={(e) => {
                        setSelected({ absRow, col: c });
                        if (isEdit) return;
                        const sel = window.getSelection();
                        if (sel && !sel.isCollapsed && sel.toString().length > 0) {
                          return;
                        }
                        if (sel) {
                          const range = document.createRange();
                          range.selectNodeContents(e.currentTarget);
                          sel.removeAllRanges();
                          sel.addRange(range);
                        }
                      }}
                      onDoubleClick={() => startEditing({ absRow, col: c })}
                    >
                      {isEdit ? (
                        <input
                          ref={inlineInputRef}
                          className="cell-inline-input"
                          value={draftValue}
                          onChange={(e) => setDraftValue(e.target.value)}
                          onBlur={() => commitCellEdit({ absRow, col: c }, draftValue)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              commitCellEdit({ absRow, col: c }, draftValue);
                            } else if (e.key === "Escape") {
                              setEditingCell(null);
                            }
                          }}
                        />
                      ) : (
                        highlightMatch(val, searchQuery || quickFilter)
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <div className="sheet-tabs" role="tablist">
        {allSheets.map((s) => (
          <button
            key={s.index}
            role="tab"
            type="button"
            draggable={allSheets.length > 1}
            aria-selected={s.index === activeSheetIndex}
            className={`${s.index === activeSheetIndex ? "mac-btn active" : "mac-btn"} sheet-tab-reorderable ${sheetDrag?.overIdx === s.index ? `drop-${sheetDrag.side}` : ""}`}
            onClick={() => onSelectSheet(s.index)}
            onDragStart={(e) => {
              e.stopPropagation();
              e.dataTransfer.setData("application/x-folio-sheet", String(s.index));
              e.dataTransfer.effectAllowed = "move";
              setSheetDrag({ fromIdx: s.index, overIdx: s.index, side: "after" });
            }}
            onDragOver={(e) => {
              if (!sheetDrag) return;
              e.preventDefault();
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              const side = e.clientX < rect.left + rect.width / 2 ? "before" : "after";
              if (sheetDrag.overIdx !== s.index || sheetDrag.side !== side) {
                setSheetDrag({ ...sheetDrag, overIdx: s.index, side });
              }
            }}
            onDrop={(e) => {
              if (!sheetDrag) return;
              e.preventDefault();
              e.stopPropagation();
              const fromIdx = sheetDrag.fromIdx;
              const rect = e.currentTarget.getBoundingClientRect();
              const side = e.clientX < rect.left + rect.width / 2 ? "before" : "after";
              setSheetDrag(null);
              if (fromIdx === s.index) return;
              const currentOrder = allSheets.map((item) => item.index);
              const fromPos = currentOrder.indexOf(fromIdx);
              const toPos = currentOrder.indexOf(s.index);
              if (fromPos < 0 || toPos < 0) return;
              const nextOrder = currentOrder.slice();
              const [moved] = nextOrder.splice(fromPos, 1);
              let insertAt = side === "before" ? toPos : toPos + 1;
              if (fromPos < insertAt) insertAt -= 1;
              nextOrder.splice(insertAt, 0, moved);
              onSheetOrderChange?.(nextOrder);
            }}
            onDragEnd={() => setSheetDrag(null)}
          >
            {s.name}
            {s.hidden ? " (hidden)" : ""}
          </button>
        ))}
        <span className="toolbar-spacer" />
        <span className="status-pill">
          {hasFilters
            ? `${totalVisibleRows.toLocaleString()} / ${totalSourceRows.toLocaleString()} rows`
            : `${totalSourceRows.toLocaleString()} rows`}
        </span>
      </div>
    </div>
  );
});
