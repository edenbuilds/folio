export interface SelectionAiContext {
  fileName: string;
  filePath?: string | null;
  docKind?: string | null;
  contextLabel?: string | null;
  selectedText: string;
}

export interface DocumentAiContext {
  fileName: string;
  filePath?: string | null;
  docKind?: string | null;
  content: string;
  maxChars?: number;
}

export function cleanPlainText(raw: string): string {
  return raw.replace(/\r\n/g, "\n").replace(/\u00a0/g, " ").trim();
}

export function buildSelectionMarkdown(ctx: SelectionAiContext): string {
  const lines: string[] = [];
  const label = ctx.fileName || "Untitled document";
  const parts: string[] = [label];
  if (ctx.contextLabel && ctx.contextLabel.trim()) {
    parts.push(ctx.contextLabel.trim());
  }
  lines.push(`**Source:** ${parts.join(" / ")}`);
  if (ctx.filePath) {
    lines.push(`**Path:** \`${ctx.filePath}\``);
  }
  if (ctx.docKind) {
    lines.push(`**Type:** ${ctx.docKind.toUpperCase()}`);
  }
  lines.push("");
  const body = cleanPlainText(ctx.selectedText);
  if (body) {
    for (const line of body.split("\n")) {
      lines.push(line.length > 0 ? `> ${line}` : ">");
    }
  }
  return lines.join("\n").trim();
}

export function buildDocumentMarkdownForAi(ctx: DocumentAiContext): string {
  const lines: string[] = [];
  const title = ctx.fileName || "Untitled document";
  lines.push(`# ${title}`);
  lines.push("");
  if (ctx.filePath) {
    lines.push(`- **Path:** \`${ctx.filePath}\``);
  }
  if (ctx.docKind) {
    lines.push(`- **Type:** ${ctx.docKind.toUpperCase()}`);
  }
  lines.push("");
  const limit = ctx.maxChars ?? 60_000;
  let body = cleanPlainText(ctx.content);
  if (body.length > limit) {
    body = `${body.slice(0, limit).trimEnd()}\n\n[Content truncated at ${limit} characters for AI context.]`;
  }
  if (body) {
    lines.push(body);
  } else {
    lines.push("_No extractable text available for this document._");
  }
  return lines.join("\n").trim();
}

export function buildExternalAiUrl(
  provider: "chatgpt" | "claude",
  prompt: string,
  maxUrlChars = 6000
): string {
  const trimmed = cleanPlainText(prompt);
  const clipped =
    trimmed.length > maxUrlChars
      ? `${trimmed.slice(0, maxUrlChars).trimEnd()}\n\n[Paste full document from clipboard for complete context.]`
      : trimmed;
  const encoded = encodeURIComponent(clipped);
  if (provider === "chatgpt") {
    return `https://chatgpt.com/?q=${encoded}`;
  }
  return `https://claude.ai/new?q=${encoded}`;
}

export function selectionToMarkdown(selection: Selection | null): string {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return "";
  const range = selection.getRangeAt(0);
  const container = document.createElement("div");
  container.appendChild(range.cloneContents());
  return domNodeToMarkdown(container).trim() || cleanPlainText(selection.toString());
}

function domNodeToMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.nodeValue ?? "";
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  const inner = () => Array.from(el.childNodes).map(domNodeToMarkdown).join("");

  switch (tag) {
    case "br":
      return "\n";
    case "strong":
    case "b":
      return `**${inner()}**`;
    case "em":
    case "i":
      return `*${inner()}*`;
    case "del":
    case "s":
      return `~~${inner()}~~`;
    case "code":
      if (el.parentElement?.tagName.toLowerCase() === "pre") return inner();
      return `\`${inner()}\``;
    case "pre":
      return `\n\`\`\`\n${el.textContent ?? ""}\n\`\`\`\n`;
    case "a": {
      const href = el.getAttribute("href") ?? "";
      return href ? `[${inner()}](${href})` : inner();
    }
    case "h1":
    case "h2":
    case "h3":
    case "h4":
    case "h5":
    case "h6": {
      const level = parseInt(tag[1], 10);
      return `\n${"#".repeat(level)} ${inner().trim()}\n\n`;
    }
    case "p":
      return `${inner().trim()}\n\n`;
    case "blockquote":
      return (
        inner()
          .trim()
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n") + "\n\n"
      );
    case "li":
      return `- ${inner().trim()}\n`;
    case "ul":
    case "ol":
      return `\n${inner()}\n`;
    case "hr":
      return "\n---\n\n";
    case "tr": {
      const cells = Array.from(el.children)
        .filter((c) => c.tagName === "TD" || c.tagName === "TH")
        .map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim());
      return cells.length ? `| ${cells.join(" | ")} |\n` : "";
    }
    default:
      return inner();
  }
}
