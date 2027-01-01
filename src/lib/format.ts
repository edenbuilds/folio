export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatError(err: unknown): string {
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function columnIndexToLabel(col: number): string {
  let n = col;
  let label = "";
  while (n >= 0) {
    label = String.fromCharCode((n % 26) + 65) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

export function isNumericString(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  // Match plain numbers, currency, percentages, and comma-formatted numbers.
  const normalized = trimmed.replace(/^[$€£¥+\-]\s*/, "").replace(/%$/, "").replace(/,/g, "");
  if (!normalized) return false;
  return /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(normalized);
}

export function isDarkColorScheme(): boolean {
  const mode = document.documentElement.dataset.themeMode;
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

export interface FriendlyError {
  title: string;
  description: string;
  detail: string | null;
}

export function describeOpenError(raw: unknown): FriendlyError {
  const msg = formatError(raw).replace(/\s+/g, " ").trim();
  const lower = msg.toLowerCase();
  const shortDetail = msg.length > 0 ? msg.slice(0, 180) : null;

  if (
    lower.includes("password") ||
    lower.includes("encrypted") ||
    lower.includes("decryption")
  ) {
    return {
      title: "This file is password-protected",
      description:
        "Folio cannot open encrypted or password-locked files directly. Unlock a copy in another app and try again.",
      detail: shortDetail,
    };
  }
  if (lower.includes("not found") || lower.includes("no such file") || lower.includes("enoent")) {
    return {
      title: "File not found",
      description: "The file may have been moved, renamed, or deleted since you last opened it.",
      detail: shortDetail,
    };
  }
  if (lower.includes("permission") || lower.includes("access denied") || lower.includes("eacces")) {
    return {
      title: "Permission denied",
      description:
        "Folio does not have permission to read this file. Move it to a readable folder or grant access.",
      detail: shortDetail,
    };
  }
  if (
    lower.includes("corrupt") ||
    lower.includes("invalid") ||
    lower.includes("malformed") ||
    lower.includes("unexpected eof") ||
    lower.includes("decode") ||
    lower.includes("parse")
  ) {
    return {
      title: "Unable to read this file",
      description:
        "The file appears to be damaged, incomplete, or uses an unexpected internal structure.",
      detail: shortDetail,
    };
  }
  if (
    lower.includes("unsupported") ||
    lower.includes("unknown format") ||
    lower.includes("extension")
  ) {
    return {
      title: "Unsupported file format",
      description:
        "Folio opens JSON, GeoJSON, Markdown, Word (.docx), PDF, Spreadsheets (.csv, .tsv, .xlsx, .xls, .ods), PowerPoint (.pptx), ZIP archives, and common images.",
      detail: shortDetail,
    };
  }
  return {
    title: "Could not open file",
    description: "Folio ran into a problem while opening this document. You can retry or pick another file.",
    detail: shortDetail,
  };
}

export type FileBadgeKind = "JSON" | "MD" | "DOCX" | "PDF" | "XLSX" | "CSV" | "TSV" | "PPTX" | "IMG" | "ZIP" | "HOME";

export function fileBadgeFromPath(filePath: string | null): FileBadgeKind {
  if (!filePath) return "HOME";
  const dot = filePath.lastIndexOf(".");
  if (dot < 0) return "MD";
  const ext = filePath.slice(dot + 1).toLowerCase();
  if (ext === "json" || ext === "geojson") return "JSON";
  if (ext === "md" || ext === "mdx" || ext === "markdown") return "MD";
  if (ext === "docx") return "DOCX";
  if (ext === "pdf") return "PDF";
  if (ext === "csv") return "CSV";
  if (ext === "tsv") return "TSV";
  if (ext === "xlsx" || ext === "xls" || ext === "xlsm" || ext === "ods") return "XLSX";
  if (ext === "pptx") return "PPTX";
  if (ext === "zip") return "ZIP";
  if (
    ["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp", "tiff", "tif", "avif", "ico"].includes(ext)
  ) {
    return "IMG";
  }
  return "MD";
}

export function fileBadgeFromDocKind(kind: string, fileName?: string): FileBadgeKind {
  if (kind === "json") return "JSON";
  if (kind === "markdown") return "MD";
  if (kind === "docx") return "DOCX";
  if (kind === "pdf") return "PDF";
  if (kind === "csv") return "CSV";
  if (kind === "tsv") return "TSV";
  if (kind === "spreadsheet") return "XLSX";
  if (kind === "pptx") return "PPTX";
  if (kind === "image") return "IMG";
  if (kind === "zip") return "ZIP";
  return fileBadgeFromPath(fileName ?? null);
}
