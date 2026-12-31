function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInline(text: string): string {
  // Extract inline code spans first so markers inside backticks are not formatted.
  const codeSlots: string[] = [];
  let out = text.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const idx = codeSlots.length;
    codeSlots.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  out = escapeHtml(out);
  // Images before links.
  out = out.replace(
    /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g,
    (_m, alt: string, src: string, title?: string) =>
      `<img src="${src}" alt="${alt}"${title ? ` title="${title}"` : ""} loading="lazy" />`
  );
  out = out.replace(
    /\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g,
    (_m, label: string, href: string, title?: string) =>
      `<a href="${href}"${title ? ` title="${title}"` : ""}>${label}</a>`
  );
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  out = out.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  out = out.replace(/(^|[^\*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  out = out.replace(/(^|[^_])_([^_\n]+)_/g, "$1<em>$2</em>");
  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx: string) => codeSlots[Number(idx)] ?? "");
  return out;
}

function isTableSeparatorLine(line: string | undefined): boolean {
  if (!line) return false;
  return /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)+\|?\s*$/.test(line);
}

function splitTableRow(row: string): string[] {
  const trimmed = row.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  const cells: string[] = [];
  let current = "";
  let inCode = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "\\" && i + 1 < trimmed.length && trimmed[i + 1] === "|") {
      current += "|";
      i++;
      continue;
    }
    if (ch === "`") {
      inCode = !inCode;
      current += ch;
      continue;
    }
    if (ch === "|" && !inCode) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

/** Lightweight preview renderer for live split-pane Markdown editing. */
export function renderMarkdownPreviewHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block.
    const fenceMatch = line.match(/^```([\w+-]*)\s*$/);
    if (fenceMatch) {
      const lang = fenceMatch[1];
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // consume closing fence
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : "";
      out.push(`<pre><code${cls}>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // Blank line.
    if (!line.trim()) {
      i++;
      continue;
    }

    // Horizontal rule.
    if (/^(?:---+|\*\*\*+|___+)\s*$/.test(line.trim())) {
      out.push("<hr />");
      i++;
      continue;
    }

    // ATX heading.
    const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const id = text
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, "")
        .trim()
        .replace(/\s+/g, "-");
      out.push(`<h${level} id="${id}">${renderInline(text)}</h${level}>`);
      i++;
      continue;
    }

    // GFM table.
    if (line.includes("|") && isTableSeparatorLine(lines[i + 1])) {
      const headCells = splitTableRow(line);
      const colCount = headCells.length;
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
        const parsed = splitTableRow(lines[i]);
        while (parsed.length < colCount) parsed.push("");
        bodyRows.push(parsed.slice(0, colCount));
        i++;
      }
      const thead = `<thead><tr>${headCells.map((c) => `<th>${renderInline(c)}</th>`).join("")}</tr></thead>`;
      const tbody = `<tbody>${bodyRows
        .map((r) => `<tr>${r.map((c) => `<td>${renderInline(c)}</td>`).join("")}</tr>`)
        .join("")}</tbody>`;
      out.push(`<table>${thead}${tbody}</table>`);
      continue;
    }

    // Blockquote.
    if (line.trimStart().startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith(">")) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      out.push(`<blockquote><p>${quoteLines.map(renderInline).join("<br />")}</p></blockquote>`);
      continue;
    }

    // Unordered list.
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const content = lines[i].replace(/^\s*[-*+]\s+/, "");
        const taskMatch = content.match(/^\[([ xX])\]\s+(.*)$/);
        if (taskMatch) {
          const checked = taskMatch[1].toLowerCase() === "x" ? " checked" : "";
          items.push(
            `<li><input type="checkbox" disabled${checked} /> ${renderInline(taskMatch[2])}</li>`
          );
        } else {
          items.push(`<li>${renderInline(content)}</li>`);
        }
        i++;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Ordered list.
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\s*\d+\.\s+/, ""))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Display math block $$...$$.
    if (line.trim() === "$$") {
      const mathLines: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== "$$") {
        mathLines.push(lines[i]);
        i++;
      }
      i++;
      out.push(`<div data-math-style="display">${escapeHtml(mathLines.join("\n"))}</div>`);
      continue;
    }

    // Paragraph.
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].startsWith("```") &&
      !/^#{1,6}\s+/.test(lines[i]) &&
      !lines[i].trimStart().startsWith(">") &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^(?:---+|\*\*\*+|___+)\s*$/.test(lines[i].trim()) &&
      !(lines[i].includes("|") && isTableSeparatorLine(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    out.push(`<p>${paraLines.map(renderInline).join("<br />")}</p>`);
  }

  return out.join("\n");
}

function serializeNodeChildren(node: Node): string {
  let out = "";
  node.childNodes.forEach((child) => {
    out += serializeNode(child);
  });
  return out;
}

function serializeNode(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.nodeValue ?? "";
  }
  if (!(node instanceof HTMLElement)) {
    return "";
  }

  const tag = node.tagName.toLowerCase();
  if (tag === "br") return "\n";
  if (tag === "hr") return "\n---\n\n";
  if (tag === "strong" || tag === "b") return `**${serializeNodeChildren(node)}**`;
  if (tag === "em" || tag === "i") return `*${serializeNodeChildren(node)}*`;
  if (tag === "s" || tag === "del" || tag === "strike") {
    return `~~${serializeNodeChildren(node)}~~`;
  }
  if (tag === "code") {
    if (node.parentElement?.tagName.toLowerCase() === "pre") {
      return node.textContent ?? "";
    }
    return `\`${node.textContent ?? ""}\``;
  }
  if (tag === "pre") {
    const codeEl = node.querySelector("code");
    const cls = codeEl?.className ?? "";
    const langMatch = cls.match(/language-([\w+-]+)/);
    const lang = langMatch ? langMatch[1] : "";
    const body = (codeEl?.textContent ?? node.textContent ?? "").replace(/\n$/, "");
    return `\`\`\`${lang}\n${body}\n\`\`\`\n\n`;
  }
  if (tag === "a") {
    const href = node.getAttribute("href") ?? "";
    const text = serializeNodeChildren(node);
    return href ? `[${text}](${href})` : text;
  }
  if (tag === "img") {
    const src = node.getAttribute("src") ?? "";
    const alt = node.getAttribute("alt") ?? "";
    return `![${alt}](${src})`;
  }
  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    return `${"#".repeat(level)} ${serializeNodeChildren(node).trim()}\n\n`;
  }
  if (tag === "p") {
    const inner = serializeNodeChildren(node).trim();
    return inner ? `${inner}\n\n` : "";
  }
  if (tag === "blockquote") {
    const body = serializeNodeChildren(node).trim();
    const quoted = body
      .split("\n")
      .map((l) => (l.trim() ? `> ${l}` : ">"))
      .join("\n");
    return `${quoted}\n\n`;
  }
  if (tag === "ul") {
    const lines: string[] = [];
    Array.from(node.children).forEach((child) => {
      if (child.tagName.toLowerCase() === "li") {
        lines.push(`- ${serializeNodeChildren(child).trim().replace(/\n+/g, " ")}`);
      }
    });
    return `${lines.join("\n")}\n\n`;
  }
  if (tag === "ol") {
    const lines: string[] = [];
    Array.from(node.children).forEach((child, idx) => {
      if (child.tagName.toLowerCase() === "li") {
        lines.push(`${idx + 1}. ${serializeNodeChildren(child).trim().replace(/\n+/g, " ")}`);
      }
    });
    return `${lines.join("\n")}\n\n`;
  }
  if (tag === "table") {
    const rawRows = Array.from(node.querySelectorAll("tr")).map((tr) =>
      Array.from(tr.children)
        .filter((el) => {
          const t = el.tagName.toLowerCase();
          return t === "th" || t === "td";
        })
        .map((cell) =>
          serializeNodeChildren(cell)
            .replace(/\r?\n+/g, " ")
            .replace(/\s+/g, " ")
            .trim()
            .replace(/(?<!\\)\|/g, "\\|")
        )
    );
    const rows = rawRows.filter((r) => r.length > 0);
    if (rows.length === 0) return "";
    const colCount = rows.reduce((max, r) => Math.max(max, r.length), 0);
    const normalizeRow = (r: string[]) => {
      const copy = r.slice();
      while (copy.length < colCount) copy.push("");
      return copy;
    };
    const head = normalizeRow(rows[0]);
    const header = `| ${head.join(" | ")} |`;
    const sep = `| ${head.map(() => "---").join(" | ")} |`;
    const body = rows.slice(1).map((r) => `| ${normalizeRow(r).join(" | ")} |`);
    return `${[header, sep, ...body].join("\n")}\n\n`;
  }

  return serializeNodeChildren(node);
}

/** Converts ProseMirror / Tiptap HTML back into clean Markdown for round-trip saving. */
export function htmlToMarkdown(html: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  return serializeNodeChildren(doc.body).replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
