import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ANNOTATION_TYPE_LABELS,
  ANNOTATION_TYPES,
  type AnnotationType,
  type FolioAnnotation,
} from "../lib/annotations";
import {
  createCommentId,
  loadDocComments,
  saveDocComments,
  type DocComment,
} from "../lib/docComments";
import type {
  EditorBlockType,
  EditorInspectorActions,
  EditorInspectorState,
} from "../lib/editorInspector";
import { fileBadgeFromDocKind, formatBytes } from "../lib/format";
import type { DocCitation } from "../lib/docIndex";
import type { HeadingItem, OpenDocumentResponse, SheetInfo } from "../types/document";
import type { ChatTab } from "./AiDrawer";
import { FileInfoContent } from "./FileInfoPanel";

const AiChatContent = lazy(() =>
  import("./AiDrawer").then((m) => ({ default: m.AiChatContent }))
);
import {
  AlignCenterIcon,
  AlignJustifyIcon,
  AlignLeftIcon,
  AlignRightIcon,
  ChatIcon,
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  CommentIcon,
  InfoIcon,
  ListTreeIcon,
  SlidersIcon,
  StickyNoteIcon,
  TrashIcon,
} from "./Icons";

export type InspectorMode = "expanded" | "rail" | "hidden";
export type InspectorTabId =
  | "info"
  | "outline"
  | "annotations"
  | "comments"
  | "ask"
  | "properties";

const STORAGE_KEY = "folio.rightInspector.v1";
const MIN_W = 260;
const MAX_W = 480;
const DEFAULT_W = 320;
const RAIL_W = 44;

const TABS: Array<{ id: InspectorTabId; label: string; icon: ReactNode }> = [
  { id: "info", label: "Info", icon: <InfoIcon size={15} /> },
  { id: "outline", label: "Outline", icon: <ListTreeIcon size={15} /> },
  { id: "annotations", label: "Annotations", icon: <StickyNoteIcon size={15} /> },
  { id: "comments", label: "Comments", icon: <CommentIcon size={15} /> },
  { id: "ask", label: "Ask", icon: <ChatIcon size={15} /> },
  { id: "properties", label: "Properties", icon: <SlidersIcon size={15} /> },
];

const HIGHLIGHT_SWATCHES = [
  { label: "Acid Lime", value: "#D2FC59" },
  { label: "Lavender", value: "#DAD9FB" },
  { label: "Cobalt Tint", value: "#DCE5FF" },
  { label: "Warm Sand", value: "#FDE68A" },
  { label: "Soft Rose", value: "#FECDD3" },
] as const;

const TEXT_COLOR_SWATCHES = [
  { label: "Ink", value: "#17161B" },
  { label: "Cobalt", value: "#3760F9" },
  { label: "Muted", value: "#52515E" },
  { label: "Crimson", value: "#991B1B" },
  { label: "Forest", value: "#166534" },
] as const;

const BLOCK_TYPE_OPTIONS: Array<{ value: EditorBlockType; label: string }> = [
  { value: "paragraph", label: "Paragraph" },
  { value: "heading1", label: "Heading 1" },
  { value: "heading2", label: "Heading 2" },
  { value: "heading3", label: "Heading 3" },
  { value: "bulletList", label: "Bullet List" },
  { value: "orderedList", label: "Ordered List" },
  { value: "taskList", label: "Task List" },
  { value: "blockquote", label: "Blockquote" },
  { value: "codeBlock", label: "Code Block" },
];

export interface PersistedInspectorPrefs {
  mode: InspectorMode;
  width: number;
  activeTab: InspectorTabId;
}

export function loadInspectorPrefs(): PersistedInspectorPrefs {
  const fallback: PersistedInspectorPrefs = {
    mode: "rail",
    width: DEFAULT_W,
    activeTab: "info",
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedInspectorPrefs>;
    const mode: InspectorMode =
      parsed.mode === "expanded" || parsed.mode === "rail" || parsed.mode === "hidden"
        ? parsed.mode
        : fallback.mode;
    const width =
      typeof parsed.width === "number" && Number.isFinite(parsed.width)
        ? Math.min(MAX_W, Math.max(MIN_W, Math.round(parsed.width)))
        : DEFAULT_W;
    const validTabs = TABS.map((t) => t.id);
    const activeTab: InspectorTabId =
      parsed.activeTab && validTabs.includes(parsed.activeTab)
        ? parsed.activeTab
        : "info";
    return { mode, width, activeTab };
  } catch {
    return fallback;
  }
}

export function saveInspectorPrefs(prefs: PersistedInspectorPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

export interface RightInspectorProps {
  mode: InspectorMode;
  width: number;
  activeTab: InspectorTabId;
  overlay: boolean;
  onModeChange: (mode: InspectorMode) => void;
  onWidthChange: (width: number) => void;
  onTabChange: (tab: InspectorTabId) => void;

  // Active document info
  doc: OpenDocumentResponse | null;
  filePath: string | null;
  editMode: boolean;
  zoomPercent: number;
  pdfPageCount?: number;
  pdfPageNum?: number;
  pptxTitles?: string[];
  pptxSlideIndex?: number;
  imageWidth?: number;
  imageHeight?: number;
  headings: HeadingItem[];
  activeHeadingId: string | null;
  sheets: SheetInfo[];
  activeSheetIndex: number;
  onJumpHeading: (id: string) => void;
  onJumpPdfPage: (page: number) => void;
  onJumpPptxSlide: (slide1Based: number) => void;
  onSelectSheet: (sheetIndex: number) => void;

  // File info props
  pinned: boolean;
  tags: string[];
  aiModelEnabled: boolean;
  onTogglePin: () => void;
  onAddTag: (tag: string) => void;
  onRemoveTag: (tag: string) => void;
  onSummarizeWithAi: (prompt: string) => void;
  onNotify: (msg: string) => void;

  // Annotations props
  annotations: FolioAnnotation[];
  annotationFilter: AnnotationType | "all";
  onAnnotationFilterChange: (filter: AnnotationType | "all") => void;
  onJumpAnnotation: (ann: FolioAnnotation) => void;
  onDeleteAnnotation: (id: string) => void;
  onExportAnnotations: (format: "json" | "md") => void;
  onTriggerImportAnnotations: () => void;

  // AI chat props
  chatActiveId: string;
  chatTabs: ChatTab[];
  canvasIds: string[];
  onCitation: (citation: DocCitation) => void;
  aiPrefillPrompt: string | null;
  onClearAiPrefill: () => void;
  aiGroupFilterPaths: string[] | null;
  aiGroupFilterName: string | null;
  onClearAiGroupFilter: () => void;
  onAiEnabledChange: (enabled: boolean) => void;

  // Editor inspector props
  editorState: EditorInspectorState | null;
  editorActions: EditorInspectorActions | null;
}

export function RightInspector(props: RightInspectorProps) {
  const {
    mode,
    width,
    activeTab,
    overlay,
    onModeChange,
    onWidthChange,
    onTabChange,
    doc,
    filePath,
    editorState,
    editorActions,
  } = props;

  const [dragging, setDragging] = useState(false);
  const grabStartRef = useRef<{ x: number; startW: number } | null>(null);
  const [outlineFilter, setOutlineFilter] = useState("");

  // Comments per file path
  const [comments, setComments] = useState<DocComment[]>([]);
  const [commentDraft, setCommentDraft] = useState("");
  const [anchorDraft, setAnchorDraft] = useState("");

  useEffect(() => {
    setComments(loadDocComments(filePath));
  }, [filePath]);

  const updateComments = (next: DocComment[]) => {
    setComments(next);
    saveDocComments(filePath, next);
  };

  const addComment = () => {
    const text = commentDraft.trim();
    if (!text) return;
    const item: DocComment = {
      id: createCommentId(),
      text,
      anchor: anchorDraft.trim() || undefined,
      resolved: false,
      createdAt: new Date().toISOString(),
    };
    updateComments([item, ...comments]);
    setCommentDraft("");
    setAnchorDraft("");
  };

  const toggleCommentResolved = (id: string) => {
    updateComments(
      comments.map((c) => (c.id === id ? { ...c, resolved: !c.resolved } : c))
    );
  };

  const deleteComment = (id: string) => {
    updateComments(comments.filter((c) => c.id !== id));
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    grabStartRef.current = { x: e.clientX, startW: width };
    setDragging(true);
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !grabStartRef.current) return;
    const delta = grabStartRef.current.x - e.clientX;
    const next = Math.min(MAX_W, Math.max(MIN_W, Math.round(grabStartRef.current.startW + delta)));
    onWidthChange(next);
  };

  const handleResizePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    grabStartRef.current = null;
    setDragging(false);
  };

  const filteredAnnotations = useMemo(() => {
    if (props.annotationFilter === "all") return props.annotations;
    return props.annotations.filter((a) => a.type === props.annotationFilter);
  }, [props.annotations, props.annotationFilter]);

  const activeTabDef = TABS.find((t) => t.id === activeTab) ?? TABS[0];
  const isExpanded = mode === "expanded";
  const isRail = mode === "rail";
  const isHidden = mode === "hidden";

  const panelWidth = isExpanded ? width : isRail && !overlay ? RAIL_W : 0;
  const openCommentCount = comments.filter((c) => !c.resolved).length;
  const docKind = doc?.initial.kind ?? null;
  const badge = doc ? fileBadgeFromDocKind(doc.metadata.kind, doc.metadata.fileName) : null;

  const renderOutline = () => {
    const q = outlineFilter.trim().toLowerCase();

    if (!doc) {
      return <p className="drawer-hint ri-empty-hint">Open a document to view its outline.</p>;
    }

    // Live Tiptap editor headings take priority while editing rich text.
    if (editorState?.active && editorState.headings.length > 0) {
      const items = editorState.headings.filter((h) =>
        q ? h.text.toLowerCase().includes(q) : true
      );
      return (
        <div className="ri-section">
          <input
            type="text"
            className="ri-input"
            placeholder="Filter headings..."
            value={outlineFilter}
            onChange={(e) => setOutlineFilter(e.target.value)}
            aria-label="Filter outline"
          />
          {items.length === 0 ? (
            <p className="drawer-hint">No matching headings.</p>
          ) : (
            <ul className="ri-outline-list">
              {items.map((h, i) => (
                <li key={`${h.pos}-${i}`}>
                  <button
                    type="button"
                    className={`ri-outline-item level-${Math.min(4, Math.max(1, h.level))}`}
                    onClick={() => {
                      editorActions?.jumpToHeading(h.pos);
                      if (overlay) onModeChange("rail");
                    }}
                  >
                    <span className="ri-outline-level">H{h.level}</span>
                    <span className="ri-outline-text">{h.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }

    if (docKind === "pdf") {
      const count = props.pdfPageCount ?? 0;
      const pages = Array.from({ length: count }, (_, idx) => idx + 1).filter((p) =>
        q ? String(p).includes(q) : true
      );
      return (
        <div className="ri-section">
          <span className="drawer-label">Pages ({count})</span>
          {count === 0 ? (
            <p className="drawer-hint">Pages will appear once loaded.</p>
          ) : (
            <ul className="ri-outline-list">
              {pages.map((p) => (
                <li key={p}>
                  <button
                    type="button"
                    className={`ri-outline-item ${p === props.pdfPageNum ? "is-active" : ""}`}
                    onClick={() => {
                      props.onJumpPdfPage(p);
                      if (overlay) onModeChange("rail");
                    }}
                  >
                    <span className="ri-outline-level">{p}</span>
                    <span className="ri-outline-text">Page {p}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }

    if (docKind === "pptx") {
      const titles = props.pptxTitles ?? [];
      const items = titles
        .map((title, idx) => ({ title: title.trim() || `Slide ${idx + 1}`, idx }))
        .filter((item) => (q ? item.title.toLowerCase().includes(q) : true));
      return (
        <div className="ri-section">
          <span className="drawer-label">Slides ({titles.length})</span>
          {items.length === 0 ? (
            <p className="drawer-hint">No slides found.</p>
          ) : (
            <ul className="ri-outline-list">
              {items.map((item) => (
                <li key={item.idx}>
                  <button
                    type="button"
                    className={`ri-outline-item ${item.idx === props.pptxSlideIndex ? "is-active" : ""}`}
                    onClick={() => {
                      props.onJumpPptxSlide(item.idx + 1);
                      if (overlay) onModeChange("rail");
                    }}
                  >
                    <span className="ri-outline-level">{item.idx + 1}</span>
                    <span className="ri-outline-text">{item.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }

    if (docKind === "tabular") {
      const items = props.sheets.filter((s) =>
        q ? s.name.toLowerCase().includes(q) : true
      );
      return (
        <div className="ri-section">
          <span className="drawer-label">Sheets ({props.sheets.length})</span>
          <ul className="ri-outline-list">
            {items.map((s) => (
              <li key={s.index}>
                <button
                  type="button"
                  className={`ri-outline-item ${s.index === props.activeSheetIndex ? "is-active" : ""}`}
                  onClick={() => {
                    props.onSelectSheet(s.index);
                    if (overlay) onModeChange("rail");
                  }}
                >
                  <span className="ri-outline-text">{s.name}</span>
                  <span className="ri-outline-meta">{s.rowCount.toLocaleString()}r</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      );
    }

    const filtered = props.headings.filter((h) =>
      q ? h.text.toLowerCase().includes(q) : true
    );
    return (
      <div className="ri-section">
        <input
          type="text"
          className="ri-input"
          placeholder={docKind === "json" ? "Filter keys..." : "Filter outline..."}
          value={outlineFilter}
          onChange={(e) => setOutlineFilter(e.target.value)}
          aria-label="Filter outline"
        />
        {filtered.length === 0 ? (
          <p className="drawer-hint">
            {docKind === "json" ? "No matching keys." : "No headings in this document."}
          </p>
        ) : (
          <ul className="ri-outline-list">
            {filtered.map((h) => (
              <li key={h.id}>
                <button
                  type="button"
                  className={`ri-outline-item level-${Math.min(4, Math.max(1, h.level))} ${props.activeHeadingId === h.id ? "is-active" : ""}`}
                  onClick={() => {
                    props.onJumpHeading(h.id);
                    if (overlay) onModeChange("rail");
                  }}
                >
                  {docKind !== "json" && <span className="ri-outline-level">H{h.level}</span>}
                  <span className="ri-outline-text">{h.text}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  const renderAnnotations = () => (
    <div className="ri-section">
      <div className="ri-row-between">
        <select
          className="sort-select compact-sort-select"
          aria-label="Filter annotations"
          value={props.annotationFilter}
          onChange={(e) =>
            props.onAnnotationFilterChange(e.target.value as AnnotationType | "all")
          }
        >
          <option value="all">All types</option>
          {ANNOTATION_TYPES.map((t) => (
            <option key={t} value={t}>
              {ANNOTATION_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <div className="ri-inline-actions">
          <button
            type="button"
            className="sidebar-mini-text-btn"
            disabled={props.annotations.length === 0}
            onClick={() => props.onExportAnnotations("json")}
          >
            JSON
          </button>
          <button
            type="button"
            className="sidebar-mini-text-btn"
            disabled={props.annotations.length === 0}
            onClick={() => props.onExportAnnotations("md")}
          >
            MD
          </button>
          <button
            type="button"
            className="sidebar-mini-text-btn"
            onClick={props.onTriggerImportAnnotations}
          >
            Import
          </button>
        </div>
      </div>

      {filteredAnnotations.length === 0 ? (
        <p className="drawer-hint">
          {props.annotations.length === 0
            ? "Select text or annotate a document to see highlights and notes here."
            : "No annotations match this filter."}
        </p>
      ) : (
        <div className="ri-card-list">
          {filteredAnnotations.map((ann) => (
            <div key={ann.id} className="ri-card">
              <button
                type="button"
                className="ri-card-main"
                onClick={() => {
                  props.onJumpAnnotation(ann);
                  if (overlay) onModeChange("rail");
                }}
              >
                <div className="ri-card-meta">
                  <span
                    className="annotation-color-dot"
                    style={{ backgroundColor: ann.color }}
                    aria-hidden="true"
                  />
                  <span>{ANNOTATION_TYPE_LABELS[ann.type]}</span>
                  {docKind === "pdf" && <span>p.{ann.page}</span>}
                </div>
                {ann.text && <p className="ri-card-quote">{ann.text}</p>}
                {ann.comment && <p className="ri-card-body">{ann.comment}</p>}
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="Delete annotation"
                title="Delete annotation"
                onClick={() => props.onDeleteAnnotation(ann.id)}
              >
                <TrashIcon size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const renderComments = () => (
    <div className="ri-section">
      {!filePath ? (
        <p className="drawer-hint">Open a saved file to add persistent comments.</p>
      ) : (
        <>
          <form
            className="ri-comment-form"
            onSubmit={(e) => {
              e.preventDefault();
              addComment();
            }}
          >
            <input
              type="text"
              className="ri-input"
              placeholder="Optional anchor / quote..."
              value={anchorDraft}
              onChange={(e) => setAnchorDraft(e.target.value)}
            />
            <textarea
              className="ri-textarea"
              rows={2}
              placeholder="Write a comment..."
              value={commentDraft}
              onChange={(e) => setCommentDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  addComment();
                }
              }}
            />
            <div className="ri-row-end">
              <button
                type="submit"
                className="mac-btn primary tool-btn-sm"
                disabled={!commentDraft.trim()}
              >
                Add Comment
              </button>
            </div>
          </form>

          {comments.length === 0 ? (
            <p className="drawer-hint">No comments for this document yet.</p>
          ) : (
            <div className="ri-card-list">
              {comments.map((cmt) => (
                <div
                  key={cmt.id}
                  className={`ri-card ri-comment-card ${cmt.resolved ? "is-resolved" : ""}`}
                >
                  <div className="ri-comment-content">
                    {cmt.anchor && <p className="ri-card-quote">"{cmt.anchor}"</p>}
                    <p className="ri-card-body">{cmt.text}</p>
                    <span className="ri-comment-date">
                      {new Date(cmt.createdAt).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  <div className="ri-comment-actions">
                    <button
                      type="button"
                      className={`icon-btn ${cmt.resolved ? "is-active" : ""}`}
                      aria-label={cmt.resolved ? "Reopen comment" : "Resolve comment"}
                      title={cmt.resolved ? "Reopen" : "Mark resolved"}
                      onClick={() => toggleCommentResolved(cmt.id)}
                    >
                      <CheckIcon size={12} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Delete comment"
                      title="Delete comment"
                      onClick={() => deleteComment(cmt.id)}
                    >
                      <TrashIcon size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );

  const renderProperties = () => {
    if (editorState?.active && editorActions) {
      return (
        <div className="ri-section">
          <div className="ri-prop-group">
            <span className="drawer-label">Block Type</span>
            <select
              className="mac-select ri-full-select"
              value={editorState.blockType}
              aria-label="Block type"
              onChange={(e) =>
                editorActions.setBlockType(e.target.value as EditorBlockType)
              }
            >
              {BLOCK_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="ri-prop-group">
            <span className="drawer-label">Alignment</span>
            <div className="ri-align-row" role="group" aria-label="Text alignment">
              {(
                [
                  { id: "left", label: "Left", icon: <AlignLeftIcon size={14} /> },
                  { id: "center", label: "Center", icon: <AlignCenterIcon size={14} /> },
                  { id: "right", label: "Right", icon: <AlignRightIcon size={14} /> },
                  { id: "justify", label: "Justify", icon: <AlignJustifyIcon size={14} /> },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`ri-seg-icon-btn ${editorState.textAlign === item.id ? "is-active" : ""}`}
                  aria-label={`Align ${item.label}`}
                  title={item.label}
                  onClick={() => editorActions.setTextAlign(item.id)}
                >
                  {item.icon}
                </button>
              ))}
            </div>
          </div>

          <div className="ri-prop-group">
            <span className="drawer-label">Text Color</span>
            <div className="swatch-row">
              {TEXT_COLOR_SWATCHES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  className={`color-dot ${editorState.textColor?.toLowerCase() === s.value.toLowerCase() ? "active" : ""}`}
                  style={{ backgroundColor: s.value }}
                  title={s.label}
                  aria-label={`Text color ${s.label}`}
                  onClick={() => editorActions.setTextColor(s.value)}
                />
              ))}
              <button
                type="button"
                className="sidebar-mini-text-btn"
                onClick={() => editorActions.setTextColor(null)}
              >
                Reset
              </button>
            </div>
          </div>

          <div className="ri-prop-group">
            <span className="drawer-label">Highlight Color</span>
            <div className="swatch-row">
              {HIGHLIGHT_SWATCHES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  className={`color-dot ${editorState.highlightColor?.toLowerCase() === s.value.toLowerCase() ? "active" : ""}`}
                  style={{ backgroundColor: s.value }}
                  title={s.label}
                  aria-label={`Highlight ${s.label}`}
                  onClick={() => editorActions.setHighlightColor(s.value)}
                />
              ))}
              <button
                type="button"
                className="sidebar-mini-text-btn"
                onClick={() => editorActions.setHighlightColor(null)}
              >
                Clear
              </button>
            </div>
          </div>

          {editorState.inTable && (
            <div className="ri-prop-group">
              <span className="drawer-label">Table Controls</span>
              <div className="ri-btn-grid">
                <button
                  type="button"
                  className="mac-btn tool-btn-sm"
                  onClick={() => editorActions.tableAction("addRowBefore")}
                >
                  + Row Above
                </button>
                <button
                  type="button"
                  className="mac-btn tool-btn-sm"
                  onClick={() => editorActions.tableAction("addRowAfter")}
                >
                  + Row Below
                </button>
                <button
                  type="button"
                  className="mac-btn tool-btn-sm"
                  onClick={() => editorActions.tableAction("addColumnBefore")}
                >
                  + Col Left
                </button>
                <button
                  type="button"
                  className="mac-btn tool-btn-sm"
                  onClick={() => editorActions.tableAction("addColumnAfter")}
                >
                  + Col Right
                </button>
                <button
                  type="button"
                  className="mac-btn tool-btn-sm"
                  onClick={() => editorActions.tableAction("toggleHeaderRow")}
                >
                  Toggle Header
                </button>
                <button
                  type="button"
                  className="mac-btn tool-btn-sm"
                  onClick={() => editorActions.tableAction("deleteRow")}
                >
                  Delete Row
                </button>
                <button
                  type="button"
                  className="mac-btn tool-btn-sm"
                  onClick={() => editorActions.tableAction("deleteColumn")}
                >
                  Delete Col
                </button>
                <button
                  type="button"
                  className="mac-btn tool-btn-sm ri-danger-btn"
                  onClick={() => editorActions.tableAction("deleteTable")}
                >
                  Delete Table
                </button>
              </div>
            </div>
          )}

          {editorState.isImage && editorState.imageAttrs && (
            <div className="ri-prop-group">
              <span className="drawer-label">Image</span>
              <label className="drawer-row stacked">
                <span className="ri-field-label">Width (e.g. 100%, 420px)</span>
                <input
                  type="text"
                  className="ri-input"
                  value={editorState.imageAttrs.width}
                  placeholder="auto"
                  onChange={(e) => editorActions.updateImage({ width: e.target.value })}
                />
              </label>
              <label className="drawer-row stacked">
                <span className="ri-field-label">Alt Text</span>
                <input
                  type="text"
                  className="ri-input"
                  value={editorState.imageAttrs.alt}
                  placeholder="Describe image..."
                  onChange={(e) => editorActions.updateImage({ alt: e.target.value })}
                />
              </label>
            </div>
          )}

          <div className="ri-prop-group">
            <span className="drawer-label">Statistics</span>
            <dl className="inspector-list">
              <div className="inspector-row">
                <dt>Words</dt>
                <dd className="tabular-nums">{editorState.wordCount.toLocaleString()}</dd>
              </div>
              <div className="inspector-row">
                <dt>Characters</dt>
                <dd className="tabular-nums">{editorState.charCount.toLocaleString()}</dd>
              </div>
              <div className="inspector-row">
                <dt>Reading Time</dt>
                <dd className="tabular-nums">
                  {editorState.readingTimeMinutes === 0
                    ? "0 min"
                    : `${editorState.readingTimeMinutes} min`}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      );
    }

    if (!doc) {
      return (
        <p className="drawer-hint ri-empty-hint">
          Open a file or start editing rich text to inspect properties.
        </p>
      );
    }

    return (
      <div className="ri-section">
        <span className="drawer-label">Document Properties</span>
        <dl className="inspector-list">
          <div className="inspector-row">
            <dt>Format</dt>
            <dd>{badge}</dd>
          </div>
          <div className="inspector-row">
            <dt>Mode</dt>
            <dd>{props.editMode ? "Editing" : "Reading"}</dd>
          </div>
          <div className="inspector-row">
            <dt>Size</dt>
            <dd className="tabular-nums">{formatBytes(doc.metadata.sizeBytes)}</dd>
          </div>
          <div className="inspector-row">
            <dt>Zoom</dt>
            <dd className="tabular-nums">{props.zoomPercent}%</dd>
          </div>
          {docKind === "pdf" && props.pdfPageCount ? (
            <div className="inspector-row">
              <dt>Pages</dt>
              <dd className="tabular-nums">
                {props.pdfPageNum ?? 1} / {props.pdfPageCount}
              </dd>
            </div>
          ) : null}
          {docKind === "pptx" && props.pptxTitles?.length ? (
            <div className="inspector-row">
              <dt>Slides</dt>
              <dd className="tabular-nums">
                {(props.pptxSlideIndex ?? 0) + 1} / {props.pptxTitles.length}
              </dd>
            </div>
          ) : null}
          {docKind === "tabular" ? (
            <div className="inspector-row">
              <dt>Sheets</dt>
              <dd className="tabular-nums">{props.sheets.length}</dd>
            </div>
          ) : null}
          {docKind === "image" && (props.imageWidth || props.imageHeight) ? (
            <div className="inspector-row">
              <dt>Dimensions</dt>
              <dd className="tabular-nums">
                {props.imageWidth} x {props.imageHeight} px
              </dd>
            </div>
          ) : null}
          {docKind === "markdown" || docKind === "docx" ? (
            <div className="inspector-row">
              <dt>Headings</dt>
              <dd className="tabular-nums">{props.headings.length}</dd>
            </div>
          ) : null}
        </dl>
        {(docKind === "markdown" || docKind === "docx") && !props.editMode && (
          <p className="drawer-hint">
            Enter Edit mode (Cmd+E) to inspect and style active blocks.
          </p>
        )}
      </div>
    );
  };

  if (isHidden && !overlay) {
    return null;
  }

  return (
    <>
      {overlay && isExpanded && (
        <div
          className="ri-scrim is-open"
          aria-hidden="true"
          onClick={() => onModeChange("rail")}
        />
      )}

      <aside
        className={`right-inspector mode-${mode} ${overlay ? "is-overlay" : ""} ${dragging ? "is-resizing" : ""}`}
        style={
          overlay
            ? { width: isExpanded ? Math.min(width, 360) : 0 }
            : { width: `${panelWidth}px` }
        }
        aria-label="Right inspector"
        aria-hidden={isHidden}
        inert={isHidden}
      >
        {isExpanded && !overlay && (
          <div
            className={`ri-resizer ${dragging ? "is-dragging" : ""}`}
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="Resize inspector"
            aria-valuemin={MIN_W}
            aria-valuemax={MAX_W}
            aria-valuenow={width}
            onDoubleClick={() => onWidthChange(DEFAULT_W)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                onWidthChange(Math.min(MAX_W, width + 16));
              } else if (e.key === "ArrowRight") {
                e.preventDefault();
                onWidthChange(Math.max(MIN_W, width - 16));
              }
            }}
            onPointerDown={handleResizePointerDown}
            onPointerMove={handleResizePointerMove}
            onPointerUp={handleResizePointerUp}
            onPointerCancel={handleResizePointerUp}
          />
        )}

        <div className="ri-rail" role="tablist" aria-label="Inspector sections">
          {TABS.map((tab) => {
            const selected = isExpanded && activeTab === tab.id;
            const badgeCount =
              tab.id === "annotations"
                ? props.annotations.length
                : tab.id === "comments"
                  ? openCommentCount
                  : 0;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-label={tab.label}
                title={tab.label}
                className={`ri-rail-btn ${selected ? "is-active" : ""}`}
                onClick={() => {
                  if (isExpanded && activeTab === tab.id) {
                    onModeChange("rail");
                  } else {
                    onTabChange(tab.id);
                    onModeChange("expanded");
                  }
                }}
              >
                {tab.icon}
                {badgeCount > 0 && (
                  <span className="ri-rail-dot" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>

        {isExpanded && (
          <div className="ri-pane" role="tabpanel" aria-label={activeTabDef.label}>
            <header className="ri-header">
              <strong className="ri-header-title">{activeTabDef.label}</strong>
              <div className="ri-header-actions">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Minimise to rail"
                  title="Collapse to rail (Cmd+Option+0)"
                  onClick={() => onModeChange("rail")}
                >
                  <ChevronRightIcon size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Hide inspector"
                  title="Hide inspector"
                  onClick={() => onModeChange("hidden")}
                >
                  <CloseIcon size={13} />
                </button>
              </div>
            </header>

            <div className={`ri-body ${activeTab === "ask" ? "is-flush" : ""}`}>
              {activeTab === "info" && (
                <FileInfoContent
                  active={isExpanded && activeTab === "info"}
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
              )}
              {activeTab === "outline" && renderOutline()}
              {activeTab === "annotations" && renderAnnotations()}
              {activeTab === "comments" && renderComments()}
              {activeTab === "ask" && (
                <Suspense fallback={<p className="drawer-hint ri-empty-hint">Loading Ask...</p>}>
                  <AiChatContent
                    active={isExpanded && activeTab === "ask"}
                    activeId={props.chatActiveId}
                    tabs={props.chatTabs}
                    canvasIds={props.canvasIds}
                    onCitation={props.onCitation}
                    prefillPrompt={props.aiPrefillPrompt}
                    onClearPrefill={props.onClearAiPrefill}
                    groupFilterPaths={props.aiGroupFilterPaths}
                    groupFilterName={props.aiGroupFilterName}
                    onClearGroupFilter={props.onClearAiGroupFilter}
                    onAiEnabledChange={props.onAiEnabledChange}
                  />
                </Suspense>
              )}
              {activeTab === "properties" && renderProperties()}
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
