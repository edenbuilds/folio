import { useMemo, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { fileBadgeFromPath, formatBytes, formatError } from "../lib/format";
import { extractZipAll, extractZipEntryToTemp } from "../lib/ipc";
import type { ZipArchiveInfo, ZipEntryInfo } from "../types/document";
import {
  ArchiveIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  FolderOpenIcon,
  KindBadge,
  OpenExternalIcon,
  SearchIcon,
} from "../components/Icons";

const SUPPORTED_EXTS = new Set([
  "md", "mdx", "markdown", "json", "geojson", "csv", "tsv",
  "xls", "xlsx", "xlsm", "ods", "docx", "pdf", "pptx", "zip",
  "png", "jpg", "jpeg", "webp", "gif", "svg", "bmp", "tiff",
  "tif", "avif", "ico",
]);

type ZipSortKey = "name" | "size" | "type";

interface Props {
  archive: ZipArchiveInfo;
  searchQuery?: string;
  onOpenExtractedFile: (tempPath: string) => void;
  onNotify: (msg: string) => void;
}

export function ZipViewer({
  archive,
  searchQuery = "",
  onOpenExtractedFile,
  onNotify,
}: Props) {
  const [localFilter, setLocalFilter] = useState("");
  const [extFilter, setExtFilter] = useState<string>("all");
  const [sortKey, setSortKey] = useState<ZipSortKey>("name");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [busyEntry, setBusyEntry] = useState<string | null>(null);
  const [extractingAll, setExtractingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileEntries = useMemo(
    () => archive.entries.filter((e) => !e.isDir),
    [archive.entries]
  );

  const availableExtensions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of fileEntries) {
      const ext = e.extension || "other";
      counts.set(ext, (counts.get(ext) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 8);
  }, [fileEntries]);

  const effectiveQuery = (localFilter || searchQuery).trim().toLowerCase();

  const visibleEntries = useMemo(() => {
    const filtered = fileEntries.filter((entry) => {
      if (extFilter !== "all") {
        const entryExt = entry.extension || "other";
        if (entryExt !== extFilter) return false;
      }
      if (!effectiveQuery) return true;
      return (
        entry.name.toLowerCase().includes(effectiveQuery) ||
        entry.path.toLowerCase().includes(effectiveQuery) ||
        entry.extension.toLowerCase().includes(effectiveQuery)
      );
    });

    const sorted = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (sortKey === "size") {
        cmp = a.uncompressedSize - b.uncompressedSize;
      } else if (sortKey === "type") {
        cmp = (a.extension || "zzz").localeCompare(b.extension || "zzz") ||
          a.path.localeCompare(b.path);
      } else {
        cmp = a.path.localeCompare(b.path);
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [fileEntries, extFilter, effectiveQuery, sortKey, sortDir]);

  const compressionRatio = useMemo(() => {
    if (archive.totalUncompressedSize <= 0) return 0;
    const saved = 1 - archive.totalCompressedSize / archive.totalUncompressedSize;
    return Math.max(0, Math.round(saved * 100));
  }, [archive.totalCompressedSize, archive.totalUncompressedSize]);

  const handleSort = (nextKey: ZipSortKey) => {
    if (sortKey === nextKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(nextKey);
      setSortDir(nextKey === "size" ? "desc" : "asc");
    }
  };

  const handleOpenEntry = async (entry: ZipEntryInfo) => {
    if (busyEntry) return;
    setError(null);
    if (!SUPPORTED_EXTS.has(entry.extension)) {
      onNotify(`.${entry.extension || "file"} is not directly previewable. Use Extract All.`);
      return;
    }
    setBusyEntry(entry.path);
    try {
      const tempPath = await extractZipEntryToTemp(archive.path, entry.path);
      onOpenExtractedFile(tempPath);
      onNotify(`Opened ${entry.name} from archive`);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusyEntry(null);
    }
  };

  const handleExtractAll = async () => {
    if (extractingAll) return;
    setError(null);
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: `Extract ${archive.fileName} to...`,
      });
      if (!selected || Array.isArray(selected)) return;
      setExtractingAll(true);
      const count = await extractZipAll(archive.path, selected);
      onNotify(`Extracted ${count} ${count === 1 ? "file" : "files"} safely`);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setExtractingAll(false);
    }
  };

  return (
    <section className="zip-viewer" aria-label={`ZIP Archive ${archive.fileName}`}>
      <header className="zip-viewer-header">
        <div className="zip-viewer-title-block">
          <div className="zip-viewer-title-row">
            <span className="zip-viewer-icon" aria-hidden="true">
              <ArchiveIcon size={16} />
            </span>
            <h2>{archive.fileName}</h2>
            <span className="zip-stat-pill">
              {fileEntries.length} {fileEntries.length === 1 ? "file" : "files"}
            </span>
          </div>
          <p className="zip-viewer-meta tabular-nums">
            <span>{formatBytes(archive.totalUncompressedSize)} uncompressed</span>
            <span>·</span>
            <span>{formatBytes(archive.totalCompressedSize)} compressed</span>
            {compressionRatio > 0 && (
              <>
                <span>·</span>
                <span>{compressionRatio}% saved</span>
              </>
            )}
          </p>
        </div>
        <div className="zip-viewer-actions">
          <button
            type="button"
            className="mac-btn primary"
            disabled={extractingAll || fileEntries.length === 0}
            onClick={() => void handleExtractAll()}
          >
            <FolderOpenIcon size={14} />
            <span>{extractingAll ? "Extracting..." : "Extract All..."}</span>
          </button>
        </div>
      </header>

      <div className="zip-controls-bar">
        <div className="zip-search-wrap">
          <SearchIcon size={13} />
          <input
            type="text"
            className="zip-search-input"
            aria-label="Filter archive entries"
            placeholder="Filter archive contents..."
            value={localFilter}
            onChange={(e) => setLocalFilter(e.target.value)}
          />
          {localFilter && (
            <button
              type="button"
              className="sidebar-filter-clear"
              aria-label="Clear archive filter"
              onClick={() => setLocalFilter("")}
            >
              <CloseIcon size={11} />
            </button>
          )}
        </div>

        <div className="zip-ext-chips" role="group" aria-label="Filter by extension">
          <button
            type="button"
            className={`format-filter-chip ${extFilter === "all" ? "is-active" : ""}`}
            aria-pressed={extFilter === "all"}
            onClick={() => setExtFilter("all")}
          >
            All ({fileEntries.length})
          </button>
          {availableExtensions.map(([ext, count]) => (
            <button
              key={ext}
              type="button"
              className={`format-filter-chip ${extFilter === ext ? "is-active" : ""}`}
              aria-pressed={extFilter === ext}
              onClick={() => setExtFilter((cur) => (cur === ext ? "all" : ext))}
            >
              .{ext} ({count})
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="viewer-inline-error zip-error" role="alert">
          {error}
        </div>
      )}

      <div className="zip-table-wrap">
        <table className="zip-table" data-doc-select-root="true">
          <thead>
            <tr>
              <th>
                <button
                  type="button"
                  className="zip-sort-btn"
                  onClick={() => handleSort("name")}
                >
                  <span>Name</span>
                  {sortKey === "name" && (sortDir === "asc" ? <ChevronUpIcon size={12} /> : <ChevronDownIcon size={12} />)}
                </button>
              </th>
              <th className="zip-col-type">
                <button
                  type="button"
                  className="zip-sort-btn"
                  onClick={() => handleSort("type")}
                >
                  <span>Type</span>
                  {sortKey === "type" && (sortDir === "asc" ? <ChevronUpIcon size={12} /> : <ChevronDownIcon size={12} />)}
                </button>
              </th>
              <th className="zip-col-size">
                <button
                  type="button"
                  className="zip-sort-btn is-right"
                  onClick={() => handleSort("size")}
                >
                  <span>Size</span>
                  {sortKey === "size" && (sortDir === "asc" ? <ChevronUpIcon size={12} /> : <ChevronDownIcon size={12} />)}
                </button>
              </th>
              <th className="zip-col-action">Open</th>
            </tr>
          </thead>
          <tbody>
            {visibleEntries.length === 0 ? (
              <tr>
                <td colSpan={4} className="zip-empty-cell">
                  {fileEntries.length === 0
                    ? "This ZIP archive does not contain any files."
                    : "No archive entries match your filter."}
                </td>
              </tr>
            ) : (
              visibleEntries.map((entry) => {
                const supported = SUPPORTED_EXTS.has(entry.extension);
                const isOpening = busyEntry === entry.path;
                const badge = supported ? fileBadgeFromPath(entry.path) : null;
                return (
                  <tr
                    key={entry.path}
                    className={`zip-entry-row ${supported ? "is-openable" : "is-unsupported"}`}
                    onClick={() => {
                      if (supported) void handleOpenEntry(entry);
                    }}
                  >
                    <td className="zip-entry-name-cell">
                      <span className="zip-entry-name" title={entry.path}>
                        {entry.path}
                      </span>
                    </td>
                    <td className="zip-col-type">
                      {badge ? (
                        <KindBadge kind={badge} compact />
                      ) : (
                        <span className="zip-raw-ext">
                          {entry.extension ? entry.extension.toUpperCase() : "FILE"}
                        </span>
                      )}
                    </td>
                    <td className="zip-col-size tabular-nums">
                      {formatBytes(entry.uncompressedSize)}
                    </td>
                    <td className="zip-col-action">
                      {supported ? (
                        <button
                          type="button"
                          className="zip-open-btn"
                          disabled={Boolean(busyEntry)}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleOpenEntry(entry);
                          }}
                          title={`Open ${entry.name} in a new tab`}
                        >
                          <OpenExternalIcon size={12} />
                          <span>{isOpening ? "Opening..." : "Open"}</span>
                        </button>
                      ) : (
                        <span className="zip-muted-label">Extract</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
