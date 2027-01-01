import { useCallback, useEffect, useRef, useState } from "react";
import { buildSelectionMarkdown, selectionToMarkdown } from "../lib/copyForAi";
import type { DocKind } from "../types/document";
import {
  CameraIcon,
  ChatIcon,
  CheckIcon,
  CommentIcon,
  CopyIcon,
  CropIcon,
  EditIcon,
  HighlightIcon,
  PlugIcon,
} from "./Icons";

export interface SelectionSnapshot {
  text: string;
  markdown: string;
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number };
  normalizedRect?: { x: number; y: number; width: number; height: number };
  pageNum?: number;
  contextLabel?: string;
}

interface Props {
  containerRef: React.RefObject<HTMLElement | null>;
  enabled: boolean;
  docKind: DocKind | null;
  fileName: string;
  filePath?: string | null;
  activePageNum?: number;
  activeHeading?: string | null;
  onHighlight: (snapshot: SelectionSnapshot) => void;
  onComment: (snapshot: SelectionSnapshot, comment: string) => void;
  onEdit?: () => void;
  onCrop?: (snapshot: SelectionSnapshot) => void;
  onAskAi: (prompt: string) => void;
  onConnectAi?: () => void;
  onNotify: (msg: string) => void;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  ta.remove();
}

function renderSnippetPngBlob(text: string, sourceLabel: string): Promise<Blob | null> {
  const maxWidth = 680;
  const padX = 28;
  const padY = 24;
  const fontSize = 15;
  const lineHeight = 23;

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);

  ctx.font = `${fontSize}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif`;
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > maxWidth - padX * 2 && line) {
      lines.push(line);
      line = w;
      if (lines.length >= 16) break;
    } else {
      line = next;
    }
  }
  if (line && lines.length < 16) lines.push(line);
  if (lines.length === 0) lines.push("(empty selection)");

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const contentHeight = lines.length * lineHeight;
  const height = padY * 2 + contentHeight + 30;
  canvas.width = maxWidth * dpr;
  canvas.height = height * dpr;
  ctx.scale(dpr, dpr);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, maxWidth, height);

  ctx.strokeStyle = "#e4e6ee";
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, maxWidth - 1, height - 1);

  ctx.fillStyle = "#3760f9";
  ctx.fillRect(0, 0, 4, height);

  ctx.fillStyle = "#17161b";
  ctx.font = `${fontSize}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif`;
  lines.forEach((ln, i) => {
    ctx.fillText(ln, padX, padY + fontSize + i * lineHeight);
  });

  ctx.fillStyle = "#686776";
  ctx.font = `600 11px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif`;
  ctx.fillText(sourceLabel, padX, height - 16);

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

async function captureSelectionPng(
  snapshot: SelectionSnapshot,
  fileName: string
): Promise<Blob | null> {
  // For PDFs or Images, crop directly from visible canvas/img when intersecting selection.
  const pdfCanvas = document.querySelector<HTMLCanvasElement>(
    ".tab-panel.is-active .pdf-page-container canvas"
  );
  if (pdfCanvas) {
    const cRect = pdfCanvas.getBoundingClientRect();
    const x1 = Math.max(cRect.left, snapshot.rect.left);
    const y1 = Math.max(cRect.top, snapshot.rect.top);
    const x2 = Math.min(cRect.right, snapshot.rect.right);
    const y2 = Math.min(cRect.bottom, snapshot.rect.bottom);
    if (x2 - x1 > 4 && y2 - y1 > 4) {
      const scaleX = pdfCanvas.width / Math.max(1, cRect.width);
      const scaleY = pdfCanvas.height / Math.max(1, cRect.height);
      const pad = 6;
      const sx = Math.max(0, (x1 - cRect.left - pad) * scaleX);
      const sy = Math.max(0, (y1 - cRect.top - pad) * scaleY);
      const sw = Math.min(pdfCanvas.width - sx, (x2 - x1 + pad * 2) * scaleX);
      const sh = Math.min(pdfCanvas.height - sy, (y2 - y1 + pad * 2) * scaleY);
      const out = document.createElement("canvas");
      out.width = Math.max(1, Math.round(sw));
      out.height = Math.max(1, Math.round(sh));
      const ctx = out.getContext("2d");
      if (ctx) {
        ctx.drawImage(pdfCanvas, sx, sy, sw, sh, 0, 0, out.width, out.height);
        return new Promise((resolve) => out.toBlob(resolve, "image/png"));
      }
    }
  }
  const sourceLabel = snapshot.contextLabel
    ? `${fileName} / ${snapshot.contextLabel}`
    : fileName;
  return renderSnippetPngBlob(snapshot.text, sourceLabel);
}

export function SelectionActionBar({
  containerRef,
  enabled,
  docKind,
  fileName,
  filePath,
  activePageNum,
  activeHeading,
  onHighlight,
  onComment,
  onEdit,
  onCrop,
  onAskAi,
  onConnectAi,
  onNotify,
}: Props) {
  const [snapshot, setSnapshot] = useState<SelectionSnapshot | null>(null);
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentDraft, setCommentDraft] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const commentInputRef = useRef<HTMLInputElement>(null);

  const flashCopied = (key: string) => {
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1100);
  };

  const clearSelectionState = useCallback(() => {
    setSnapshot(null);
    setCommentOpen(false);
    setCommentDraft("");
  }, []);

  const readSelection = useCallback(() => {
    if (!enabled) {
      clearSelectionState();
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      if (!commentOpen) clearSelectionState();
      return;
    }
    const text = sel.toString().trim();
    if (!text) {
      if (!commentOpen) clearSelectionState();
      return;
    }
    const root = containerRef.current;
    const range = sel.getRangeAt(0);
    if (root && !root.contains(range.commonAncestorContainer)) {
      clearSelectionState();
      return;
    }
    const activeEl =
      range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
        ? (range.commonAncestorContainer as HTMLElement)
        : range.commonAncestorContainer.parentElement;
    if (activeEl?.closest("input, textarea, .selection-action-bar, .side-drawer, .modal-card")) {
      return;
    }

    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      clearSelectionState();
      return;
    }

    let normalizedRect: SelectionSnapshot["normalizedRect"];
    const pdfPage = activeEl?.closest<HTMLElement>(".pdf-page-container");
    if (pdfPage) {
      const pRect = pdfPage.getBoundingClientRect();
      if (pRect.width > 0 && pRect.height > 0) {
        normalizedRect = {
          x: clamp((rect.left - pRect.left) / pRect.width, 0, 1),
          y: clamp((rect.top - pRect.top) / pRect.height, 0, 1),
          width: clamp(rect.width / pRect.width, 0.01, 1),
          height: clamp(rect.height / pRect.height, 0.01, 1),
        };
      }
    }

    const contextLabel =
      docKind === "pdf" && activePageNum
        ? `Page ${activePageNum}`
        : activeHeading || undefined;

    setSnapshot({
      text,
      markdown: selectionToMarkdown(sel) || text,
      rect: {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
      normalizedRect,
      pageNum: docKind === "pdf" ? activePageNum : undefined,
      contextLabel,
    });
  }, [enabled, containerRef, docKind, activePageNum, activeHeading, commentOpen, clearSelectionState]);

  useEffect(() => {
    if (!enabled) {
      clearSelectionState();
      return;
    }
    let timer: number | undefined;
    const scheduleRead = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(readSelection, 40);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (barRef.current?.contains(e.target as Node)) return;
      if (commentOpen) {
        setCommentOpen(false);
        setCommentDraft("");
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        clearSelectionState();
      }
    };
    const onScroll = () => {
      if (snapshot && !commentOpen) {
        readSelection();
      }
    };
    document.addEventListener("selectionchange", scheduleRead);
    document.addEventListener("mouseup", scheduleRead);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", scheduleRead);
    return () => {
      if (timer) window.clearTimeout(timer);
      document.removeEventListener("selectionchange", scheduleRead);
      document.removeEventListener("mouseup", scheduleRead);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", scheduleRead);
    };
  }, [enabled, readSelection, clearSelectionState, commentOpen, snapshot]);

  useEffect(() => {
    if (commentOpen) {
      window.setTimeout(() => commentInputRef.current?.focus(), 20);
    }
  }, [commentOpen]);

  if (!enabled || !snapshot) return null;

  const canEdit = docKind === "markdown" || docKind === "docx";
  const canCrop = docKind === "pdf" || docKind === "image";

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const estWidth = Math.min(vw - 24, commentOpen ? 420 : 540);
  const estHeight = commentOpen ? 90 : 40;
  const centerX = snapshot.rect.left + snapshot.rect.width / 2;
  const left = clamp(centerX - estWidth / 2, 12, Math.max(12, vw - estWidth - 12));
  const preferAbove = snapshot.rect.top - estHeight - 12 >= 58;
  const top = preferAbove
    ? clamp(snapshot.rect.top - estHeight - 10, 12, vh - estHeight - 12)
    : clamp(snapshot.rect.bottom + 10, 12, vh - estHeight - 12);

  const handleCopy = async () => {
    try {
      await copyText(snapshot.text);
      flashCopied("copy");
      onNotify("Copied selection.");
    } catch {
      onNotify("Could not copy selection.");
    }
  };

  const handleCopyMd = async () => {
    try {
      await copyText(snapshot.markdown);
      flashCopied("md");
      onNotify("Copied selection as Markdown.");
    } catch {
      onNotify("Could not copy Markdown.");
    }
  };

  const handleCopyForAi = async () => {
    const md = buildSelectionMarkdown({
      fileName,
      filePath,
      docKind,
      contextLabel: snapshot.contextLabel,
      selectedText: snapshot.markdown || snapshot.text,
    });
    try {
      await copyText(md);
      flashCopied("ai");
      onNotify("Copied selection with context for AI.");
    } catch {
      onNotify("Could not copy selection.");
    }
  };

  const handleAskAi = () => {
    const md = buildSelectionMarkdown({
      fileName,
      filePath,
      docKind,
      contextLabel: snapshot.contextLabel,
      selectedText: snapshot.text,
    });
    onAskAi(`Explain this excerpt:\n\n${md}`);
    clearSelectionState();
  };

  const handleScreenshot = async () => {
    const blob = await captureSelectionPng(snapshot, fileName);
    if (!blob) {
      onNotify("Could not capture selection screenshot.");
      return;
    }
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        onNotify("Copied selection PNG to clipboard.");
        return;
      }
    } catch {
      // Fall through to download when clipboard image write is blocked.
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileName.replace(/\.[^.]+$/, "") || "selection"}.png`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onNotify("Saved selection screenshot PNG.");
  };

  const submitComment = () => {
    const body = commentDraft.trim();
    if (!body) return;
    onComment(snapshot, body);
    onNotify("Added comment annotation.");
    clearSelectionState();
    window.getSelection()?.removeAllRanges();
  };

  return (
    <div
      ref={barRef}
      className="selection-action-bar"
      role="toolbar"
      aria-label="Selection actions"
      style={{ left, top, maxWidth: vw - 24 }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="selection-action-row">
        <button type="button" className="sel-btn" onClick={() => void handleCopy()} title="Copy plain text">
          {copiedKey === "copy" ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
          <span>Copy</span>
        </button>
        <button type="button" className="sel-btn" onClick={() => void handleCopyMd()} title="Copy as Markdown">
          {copiedKey === "md" ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
          <span>Copy MD</span>
        </button>
        {canEdit && onEdit && (
          <button
            type="button"
            className="sel-btn"
            onClick={() => {
              onEdit();
              clearSelectionState();
            }}
            title="Edit document (Cmd+E)"
          >
            <EditIcon size={12} />
            <span>Edit</span>
          </button>
        )}
        <span className="sel-divider" aria-hidden="true" />
        <button
          type="button"
          className="sel-btn"
          onClick={() => {
            onHighlight(snapshot);
            onNotify("Added highlight annotation.");
            clearSelectionState();
            window.getSelection()?.removeAllRanges();
          }}
          title="Highlight selection"
        >
          <HighlightIcon size={12} />
          <span>Highlight</span>
        </button>
        <button
          type="button"
          className={`sel-btn ${commentOpen ? "is-active" : ""}`}
          onClick={() => setCommentOpen((v) => !v)}
          title="Add comment annotation"
        >
          <CommentIcon size={12} />
          <span>Comment</span>
        </button>
        <button type="button" className="sel-btn" onClick={() => void handleScreenshot()} title="Screenshot selection as PNG">
          <CameraIcon size={12} />
          <span>PNG</span>
        </button>
        {canCrop && onCrop && (
          <button
            type="button"
            className="sel-btn"
            onClick={() => {
              onCrop(snapshot);
              clearSelectionState();
            }}
            title="Crop region"
          >
            <CropIcon size={12} />
            <span>Crop</span>
          </button>
        )}
        <span className="sel-divider" aria-hidden="true" />
        <button type="button" className="sel-btn sel-btn-ai" onClick={handleAskAi} title="Ask Document Chat about selection">
          <ChatIcon size={12} />
          <span>Ask AI</span>
        </button>
        <button type="button" className="sel-btn" onClick={() => void handleCopyForAi()} title="Copy Markdown with file and section context for AI">
          {copiedKey === "ai" ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
          <span>Copy for AI</span>
        </button>
        {onConnectAi && (
          <button
            type="button"
            className="sel-btn"
            onClick={() => {
              onConnectAi();
              clearSelectionState();
            }}
            title="Connect this file to an AI client via MCP"
          >
            <PlugIcon size={12} />
            <span>Connect AI</span>
          </button>
        )}
      </div>

      {commentOpen && (
        <form
          className="selection-comment-form"
          onMouseDown={(e) => e.stopPropagation()}
          onSubmit={(e) => {
            e.preventDefault();
            submitComment();
          }}
        >
          <input
            ref={commentInputRef}
            type="text"
            className="selection-comment-input"
            placeholder="Write a comment..."
            value={commentDraft}
            onChange={(e) => setCommentDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                setCommentOpen(false);
                setCommentDraft("");
              }
            }}
          />
          <button type="submit" className="mac-btn primary sel-save-btn" disabled={!commentDraft.trim()}>
            Save
          </button>
        </form>
      )}
    </div>
  );
}
