import { useCallback, useEffect, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { fileBadgeFromDocKind, formatError } from "../lib/format";
import { searchFolder, searchOpenDocuments } from "../lib/ipc";
import type { GlobalSearchHit } from "../types/document";
import { CloseIcon, FolderOpenIcon, KindBadge, SearchIcon } from "./Icons";

type SearchScope = "tabs" | "folder";

interface Props {
  open: boolean;
  onClose: () => void;
  defaultFolderPath: string | null;
  onSelectHit: (hit: GlobalSearchHit, query: string) => void;
}

function formatDisplayDir(fullPath: string): string {
  return fullPath.replace(/^\/Users\/[^/]+/, "~").replace(/^\/home\/[^/]+/, "~");
}

function renderHighlightedSnippet(snippet: string, query: string) {
  const trimmed = query.trim();
  if (!trimmed) return snippet;
  const lowerSnippet = snippet.toLowerCase();
  const lowerQuery = trimmed.toLowerCase();
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let matchIdx = lowerSnippet.indexOf(lowerQuery, cursor);
  let key = 0;

  while (matchIdx >= 0) {
    if (matchIdx > cursor) {
      parts.push(snippet.slice(cursor, matchIdx));
    }
    const end = matchIdx + trimmed.length;
    parts.push(
      <mark key={key++} className="folio-find">
        {snippet.slice(matchIdx, end)}
      </mark>
    );
    cursor = end;
    matchIdx = lowerSnippet.indexOf(lowerQuery, cursor);
  }
  if (cursor < snippet.length) {
    parts.push(snippet.slice(cursor));
  }
  return parts;
}

export function GlobalSearchModal({
  open,
  onClose,
  defaultFolderPath,
  onSelectHit,
}: Props) {
  const [scope, setScope] = useState<SearchScope>("tabs");
  const [query, setQuery] = useState("");
  const [folderPath, setFolderPath] = useState<string | null>(defaultFolderPath);
  const [hits, setHits] = useState<GlobalSearchHit[]>([]);
  const [scannedFiles, setScannedFiles] = useState<number | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const reqIdRef = useRef(0);
  const folderInitializedRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    if (!folderInitializedRef.current && defaultFolderPath) {
      setFolderPath(defaultFolderPath);
      folderInitializedRef.current = true;
    } else if (!folderPath && defaultFolderPath) {
      setFolderPath(defaultFolderPath);
    }
    setError(null);
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [open, defaultFolderPath, folderPath]);

  const runSearch = useCallback(
    async (targetScope: SearchScope, rawQuery: string, targetFolder: string | null) => {
      const trimmed = rawQuery.trim();
      const myReqId = ++reqIdRef.current;

      if (!trimmed) {
        setHits([]);
        setScannedFiles(null);
        setTruncated(false);
        setError(null);
        setLoading(false);
        return;
      }

      if (targetScope === "folder" && !targetFolder) {
        setHits([]);
        setScannedFiles(null);
        setTruncated(false);
        setLoading(false);
        setError(null);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        if (targetScope === "tabs") {
          const results = await searchOpenDocuments(trimmed);
          if (reqIdRef.current !== myReqId) return;
          setHits(results);
          setScannedFiles(null);
          setTruncated(false);
          setActiveIndex(0);
        } else {
          const res = await searchFolder(targetFolder!, trimmed, 50);
          if (reqIdRef.current !== myReqId) return;
          setHits(res.hits);
          setScannedFiles(res.scannedFiles);
          setTruncated(res.truncated);
          setActiveIndex(0);
        }
      } catch (err) {
        if (reqIdRef.current !== myReqId) return;
        setHits([]);
        setScannedFiles(null);
        setTruncated(false);
        setError(formatError(err));
      } finally {
        if (reqIdRef.current === myReqId) {
          setLoading(false);
        }
      }
    },
    []
  );

  // Debounced live search when typing or changing scope/folder.
  useEffect(() => {
    if (!open) return;
    if (!query.trim()) {
      reqIdRef.current += 1;
      setHits([]);
      setScannedFiles(null);
      setTruncated(false);
      setLoading(false);
      setError(null);
      return;
    }
    const delay = scope === "tabs" ? 160 : 280;
    const timer = window.setTimeout(() => {
      void runSearch(scope, query, folderPath);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [open, scope, query, folderPath, runSearch]);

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

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(
      `[data-search-index="${activeIndex}"]`
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  if (!open) return null;

  const chooseFolder = async () => {
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        defaultPath: folderPath ?? defaultFolderPath ?? undefined,
      });
      if (typeof selected === "string" && selected.trim()) {
        folderInitializedRef.current = true;
        setFolderPath(selected);
      }
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handleSelect = (hit: GlobalSearchHit) => {
    const q = query.trim();
    onClose();
    onSelectHit(hit, q);
  };

  const totalMatches = hits.reduce((sum, h) => sum + h.matchCount, 0);

  return (
    <div
      className="modal-backdrop global-search-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="global-search-title"
      onClick={onClose}
    >
      <div
        className="modal-card global-search-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2 id="global-search-title">Search Across Files</h2>
            <p className="modal-subtitle">
              Find text inside open tabs or across every supported document in a folder.
            </p>
          </div>
          <button
            className="icon-btn"
            type="button"
            onClick={onClose}
            aria-label="Close global search"
            title="Close (Esc)"
          >
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="global-search-controls">
          <div className="segmented-toggle" role="tablist" aria-label="Search scope">
            <div className="seg-track seg-track-2">
              <span
                className="seg-thumb"
                aria-hidden="true"
                style={{
                  transform: `translateX(${scope === "folder" ? 100 : 0}%)`,
                }}
              />
              <button
                type="button"
                role="tab"
                aria-selected={scope === "tabs"}
                className={`segmented-btn ${scope === "tabs" ? "active" : ""}`}
                onClick={() => setScope("tabs")}
              >
                Open Tabs
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={scope === "folder"}
                className={`segmented-btn ${scope === "folder" ? "active" : ""}`}
                onClick={() => setScope("folder")}
              >
                Folder
              </button>
            </div>
          </div>

          {scope === "folder" && (
            <div className="global-folder-bar">
              <span
                className="global-folder-path"
                title={folderPath ?? "No folder selected"}
              >
                <FolderOpenIcon size={13} />
                <span>
                  {folderPath
                    ? formatDisplayDir(folderPath)
                    : "No folder selected"}
                </span>
              </span>
              <button
                type="button"
                className="mac-btn pill-tool"
                onClick={() => void chooseFolder()}
              >
                Choose Folder...
              </button>
            </div>
          )}
        </div>

        <div className="palette-input-row global-search-input-row">
          <SearchIcon size={15} />
          <input
            ref={inputRef}
            className="palette-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              scope === "tabs"
                ? "Search all open tabs..."
                : "Search documents in selected folder..."
            }
            aria-label="Global search query"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                if (hits.length > 0) {
                  setActiveIndex((i) => (i + 1) % hits.length);
                }
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                if (hits.length > 0) {
                  setActiveIndex((i) => (i - 1 + hits.length) % hits.length);
                }
              } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (hits.length > 0 && hits[activeIndex] && !loading) {
                  handleSelect(hits[activeIndex]);
                } else {
                  void runSearch(scope, query, folderPath);
                }
              }
            }}
          />
          {loading && <div className="spinner-ring global-search-spinner" aria-hidden="true" />}
          {query && !loading && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              aria-label="Clear search"
            >
              <CloseIcon size={12} />
            </button>
          )}
        </div>

        {error && (
          <div className="viewer-inline-error global-search-error" role="alert">
            {error}
          </div>
        )}

        <div className="global-search-meta" role="status">
          {scope === "folder" && scannedFiles !== null ? (
            <span>
              {hits.length} {hits.length === 1 ? "file" : "files"} ({totalMatches}{" "}
              {totalMatches === 1 ? "match" : "matches"}) · Scanned {scannedFiles}{" "}
              {scannedFiles === 1 ? "file" : "files"}
              {truncated ? " (results truncated)" : ""}
            </span>
          ) : query.trim() && !loading ? (
            <span>
              {hits.length} {hits.length === 1 ? "file" : "files"} ({totalMatches}{" "}
              {totalMatches === 1 ? "match" : "matches"})
            </span>
          ) : scope === "folder" && !folderPath ? (
            <span>Select a folder to search Markdown, DOCX, PPTX, CSV, TSV, and spreadsheets.</span>
          ) : (
            <span>Supports Markdown, DOCX, PPTX, CSV, TSV, and spreadsheets.</span>
          )}
        </div>

        <div ref={listRef} className="global-search-results" role="listbox">
          {!query.trim() ? (
            <div className="palette-empty">
              Start typing to search across {scope === "tabs" ? "your open tabs" : "the selected folder"}.
            </div>
          ) : scope === "folder" && !folderPath ? (
            <div className="palette-empty">
              Click &quot;Choose Folder...&quot; to pick a directory to search.
            </div>
          ) : loading && hits.length === 0 ? (
            <div className="palette-empty">Searching documents...</div>
          ) : hits.length === 0 ? (
            <div className="palette-empty">
              No matches found for &quot;{query.trim()}&quot;.
            </div>
          ) : (
            hits.map((hit, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={`${hit.path}:${hit.location}:${idx}`}
                  data-search-index={idx}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`global-hit-row ${isSelected ? "is-selected" : ""}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => handleSelect(hit)}
                >
                  <div className="global-hit-header">
                    <span className="global-hit-title">
                      <KindBadge kind={fileBadgeFromDocKind(hit.kind, hit.fileName)} compact />
                      <span className="global-hit-name">{hit.fileName}</span>
                    </span>
                    <span className="global-hit-pills">
                      {hit.location && (
                        <span className="global-location-pill">{hit.location}</span>
                      )}
                      <span className="match-pill">
                        {hit.matchCount} {hit.matchCount === 1 ? "match" : "matches"}
                      </span>
                    </span>
                  </div>
                  <p className="global-hit-snippet">
                    {renderHighlightedSnippet(hit.snippet, query)}
                  </p>
                </button>
              );
            })
          )}
        </div>

        <div className="palette-footer">
          <span className="palette-hint">
            <kbd className="kbd-pill">↑↓</kbd> Navigate
          </span>
          <span className="palette-hint">
            <kbd className="kbd-pill">Enter</kbd> Open &amp; jump to match
          </span>
          <span className="palette-hint">
            <kbd className="kbd-pill">Esc</kbd> Close
          </span>
        </div>
      </div>
    </div>
  );
}
