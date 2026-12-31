import { useCallback, useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { readSheetPage } from "../lib/ipc";
import type { SheetInfo } from "../types/document";

const PAGE_SIZE = 200;
const ROW_HEIGHT = 30;

interface Props {
  docId: string;
  sheets: SheetInfo[];
  activeSheetIndex: number;
  onSelectSheet: (index: number) => void;
  searchQuery: string;
  onScrollTopChange: (scrollTop: number) => void;
}

export function TabularViewer({
  docId,
  sheets,
  activeSheetIndex,
  onSelectSheet,
  searchQuery,
  onScrollTopChange,
}: Props) {
  const [headers, setHeaders] = useState<string[]>([]);
  const [colCount, setColCount] = useState(0);
  const [matchedRows, setMatchedRows] = useState(0);
  const [totalRows, setTotalRows] = useState(0);
  const [pages, setPages] = useState<Map<number, string[][]>>(() => new Map());
  const [error, setError] = useState<string | null>(null);

  const inFlight = useRef<Set<number>>(new Set());
  // Generation token invalidates stale async responses after sheet/filter/doc changes.
  const genRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  const loadPage = useCallback(
    async (pageIdx: number, gen: number, isReset = false) => {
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
          filter: searchQuery || undefined,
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
        const msg =
          typeof err === "object" && err !== null && "message" in err
            ? String((err as { message: unknown }).message)
            : String(err);
        setError(msg);
      } finally {
        if (gen === genRef.current) {
          inFlight.current.delete(pageIdx);
        }
      }
    },
    [docId, activeSheetIndex, searchQuery]
  );

  useEffect(() => {
    genRef.current += 1;
    const currentGen = genRef.current;
    inFlight.current.clear();
    setPages(new Map());
    setError(null);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    onScrollTopChange(0);
    void loadPage(0, currentGen, true);
  }, [docId, activeSheetIndex, searchQuery, loadPage, onScrollTopChange]);

  const rowVirtualizer = useVirtualizer({
    count: matchedRows,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 20,
  });

  const virtualItems = rowVirtualizer.getVirtualItems();

  useEffect(() => {
    if (virtualItems.length === 0) return;
    const currentGen = genRef.current;
    const firstPage = Math.floor(virtualItems[0].index / PAGE_SIZE);
    const lastPage = Math.floor(virtualItems[virtualItems.length - 1].index / PAGE_SIZE);
    for (let p = firstPage; p <= lastPage; p++) {
      if (!pages.has(p) && !inFlight.current.has(p)) {
        void loadPage(p, currentGen);
      }
    }
  }, [virtualItems, pages, loadPage]);

  const displayCols = Math.max(colCount, headers.length);

  return (
    <div className="tabular-shell">
      {error && <div className="viewer-inline-error">{error}</div>}
      <div
        className="tabular-viewport"
        ref={scrollRef}
        onScroll={(e) => onScrollTopChange(e.currentTarget.scrollTop)}
      >
        <div
          className="tabular-header"
          style={{ gridTemplateColumns: `60px repeat(${displayCols}, minmax(124px, 1fr))` }}
        >
          <div className="cell row-num">#</div>
          {Array.from({ length: displayCols }, (_, c) => (
            <div className="cell" key={c}>
              {headers[c] || `Col ${c + 1}`}
            </div>
          ))}
        </div>

        <div style={{ height: rowVirtualizer.getTotalSize(), position: "relative" }}>
          {virtualItems.map((item) => {
            const page = pages.get(Math.floor(item.index / PAGE_SIZE));
            const row = page?.[item.index % PAGE_SIZE];
            return (
              <div
                key={item.key}
                className="tabular-row"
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
                <div className="cell row-num">{item.index + 1}</div>
                {Array.from({ length: displayCols }, (_, c) => (
                  <div className="cell" key={c} title={row?.[c] ?? ""}>
                    {row ? row[c] ?? "" : ""}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>

      <div className="sheet-tabs" role="tablist">
        {sheets.length > 1 &&
          sheets.map((s) => (
            <button
              key={s.index}
              role="tab"
              type="button"
              aria-selected={s.index === activeSheetIndex}
              className={s.index === activeSheetIndex ? "mac-btn active" : "mac-btn"}
              onClick={() => onSelectSheet(s.index)}
            >
              {s.name}
              {s.hidden ? " (hidden)" : ""}
            </button>
          ))}
        <span className="toolbar-spacer" />
        <span className="status-pill">
          {searchQuery
            ? `${matchedRows.toLocaleString()} / ${totalRows.toLocaleString()} rows`
            : `${totalRows.toLocaleString()} rows`}
        </span>
      </div>
    </div>
  );
}
