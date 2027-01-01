import { useEffect, useRef, useState } from "react";
import { buildDocumentMarkdownForAi, buildExternalAiUrl } from "../lib/copyForAi";
import {
  ChatIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  OpenExternalIcon,
  PlugIcon,
} from "./Icons";

interface Props {
  fileName: string;
  filePath?: string | null;
  docKind?: string | null;
  readDocumentText: () => Promise<string>;
  onAskAboutPage: (prefill: string) => void;
  onConnectAi?: () => void;
  onNotify: (message: string) => void;
}

async function writeClipboard(text: string): Promise<void> {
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

export function PageAiActions({
  fileName,
  filePath,
  docKind,
  readDocumentText,
  onAskAboutPage,
  onConnectAi,
  onNotify,
}: Props) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const buildMd = async (): Promise<string> => {
    const content = await readDocumentText();
    return buildDocumentMarkdownForAi({
      fileName,
      filePath,
      docKind,
      content,
    });
  };

  const handleCopyMarkdown = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const md = await buildMd();
      await writeClipboard(md);
      setCopied(true);
      onNotify("Copied document Markdown for AI.");
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      onNotify("Could not copy document for AI.");
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };

  const handleAsk = async () => {
    setOpen(false);
    onAskAboutPage(`Summarize the key points in "${fileName}".`);
  };

  const handleOpenProvider = async (provider: "chatgpt" | "claude") => {
    if (busy) return;
    setBusy(true);
    try {
      const md = await buildMd();
      await writeClipboard(md).catch(() => {});
      const prompt = `Please review this document and answer questions about it.\n\n${md}`;
      const url = buildExternalAiUrl(provider, prompt);
      window.open(url, "_blank", "noopener,noreferrer");
      onNotify(
        `Opened ${provider === "chatgpt" ? "ChatGPT" : "Claude"} (full Markdown copied to clipboard).`
      );
    } catch {
      onNotify(`Could not open ${provider === "chatgpt" ? "ChatGPT" : "Claude"}.`);
    } finally {
      setBusy(false);
      setOpen(false);
    }
  };

  return (
    <div ref={wrapRef} className="page-ai-actions" aria-label="Document AI actions">
      <div className="page-ai-split">
        <button
          type="button"
          className="page-ai-btn"
          disabled={busy}
          onClick={() => void handleCopyMarkdown()}
          title="Copy whole document as clean Markdown for AI"
        >
          {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
          <span>{copied ? "Copied" : "Copy for AI"}</span>
        </button>
        <button
          type="button"
          className={`page-ai-chevron ${open ? "is-open" : ""}`}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="More AI actions"
          title="More AI actions"
          onClick={() => setOpen((v) => !v)}
        >
          <ChevronDownIcon size={11} />
        </button>
      </div>

      {open && (
        <div className="page-ai-menu" role="menu">
          <button type="button" role="menuitem" className="popover-item" onClick={() => void handleCopyMarkdown()}>
            <CopyIcon size={13} />
            <span>Copy Markdown for AI</span>
          </button>
          <button type="button" role="menuitem" className="popover-item" onClick={() => void handleAsk()}>
            <ChatIcon size={13} />
            <span>Ask about this page</span>
          </button>
          {onConnectAi && (
            <button
              type="button"
              role="menuitem"
              className="popover-item"
              onClick={() => {
                setOpen(false);
                onConnectAi();
              }}
            >
              <PlugIcon size={13} />
              <span>Connect to AI (MCP)</span>
            </button>
          )}
          <div className="popover-sep" role="separator" />
          <button type="button" role="menuitem" className="popover-item" onClick={() => void handleOpenProvider("chatgpt")}>
            <OpenExternalIcon size={13} />
            <span>Open in ChatGPT</span>
          </button>
          <button type="button" role="menuitem" className="popover-item" onClick={() => void handleOpenProvider("claude")}>
            <OpenExternalIcon size={13} />
            <span>Open in Claude</span>
          </button>
        </div>
      )}
    </div>
  );
}
