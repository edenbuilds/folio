export type ESignMode = "fill-and-sign" | "prepare-request";

export type ESignFieldType =
  | "signature"
  | "initials"
  | "date"
  | "text"
  | "checkbox"
  | "request-placeholder";

export interface ESignField {
  id: string;
  type: ESignFieldType;
  /** 1-based page number. */
  page: number;
  /** Normalized X in [0, 1] relative to page width. */
  x: number;
  /** Normalized Y in [0, 1] relative to page height (top-left origin). */
  y: number;
  /** Normalized width in (0, 1]. */
  width: number;
  /** Normalized height in (0, 1]. */
  height: number;
  /** Label shown for placeholders or field summaries. */
  label?: string;
  /** Text value for date / text / initials fallback. */
  value?: string;
  /** Checked state for checkbox fields. */
  checked?: boolean;
  /** Optional PNG data URL override (defaults to signatureImageDataUrl for signature fields). */
  imageDataUrl?: string;
}

export interface ApplyESignOptions {
  pdfBytes: Uint8Array;
  fileName: string;
  signerName: string;
  signerEmail?: string;
  mode: ESignMode;
  fields: ESignField[];
  signatureImageDataUrl?: string | null;
  signedAt?: Date;
}

export interface ApplyESignResult {
  bytes: Uint8Array;
  sha256: string;
  signedAtIso: string;
  signedAtLocal: string;
  fieldCount: number;
  auditPageAppended: boolean;
}

export const ESIGN_FIELD_LABELS: Record<ESignFieldType, string> = {
  signature: "Signature",
  initials: "Initials",
  date: "Date",
  text: "Text",
  checkbox: "Checkbox",
  "request-placeholder": "Signature Needed",
};

export const ESIGN_LEGAL_NOTICE =
  "Notice: This document contains an electronic signature with an embedded SHA-256 audit trail of the original PDF bytes prior to signing. It is not a CA-issued PAdES or AATL digital certificate signature.";

export function createESignFieldId(): string {
  return `esf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
  const out = new Uint8Array(digest);
  return Array.from(out, (b) => b.toString(16).padStart(2, "0")).join("");
}

function sanitizePdfText(input: string): string {
  return input
    .replace(/\u2014/g, "-")
    .replace(/\u2013/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/[^\x20-\x7e\xa0-\xff]/g, " ");
}

function decodeDataUrlBytes(dataUrl: string): { bytes: Uint8Array; isPng: boolean } | null {
  const match = /^data:(image\/(?:png|jpeg|jpg));base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const base64 = match[2];
  let binary: string;
  if (typeof globalThis.atob === "function") {
    binary = globalThis.atob(base64);
  } else {
    const nodeBuffer = (globalThis as { Buffer?: { from: (s: string, enc: string) => { toString: (enc: string) => string } } }).Buffer;
    if (!nodeBuffer) return null;
    binary = nodeBuffer.from(base64, "base64").toString("binary");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { bytes, isPng: mime === "image/png" };
}

function wrapText(
  text: string,
  maxWidth: number,
  font: import("pdf-lib").PDFFont,
  fontSize: number
): string[] {
  const words = sanitizePdfText(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function formatFieldSummary(fields: ESignField[]): string {
  if (fields.length === 0) return "None";
  const counts = new Map<ESignFieldType, number>();
  for (const field of fields) {
    counts.set(field.type, (counts.get(field.type) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([type, count]) => `${ESIGN_FIELD_LABELS[type]}: ${count}`)
    .join(", ");
}

export function deriveInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export async function applyESignAndAuditTrail(
  options: ApplyESignOptions
): Promise<ApplyESignResult> {
  const {
    pdfBytes,
    fileName,
    signerName,
    signerEmail,
    mode,
    fields,
    signatureImageDataUrl,
    signedAt = new Date(),
  } = options;

  const sha256 = await computeSha256Hex(pdfBytes);
  const signedAtIso = signedAt.toISOString();
  const signedAtLocal = signedAt.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  });

  const pdfLib = await import("pdf-lib");
  const pdfDoc = await pdfLib.PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const fontRegular = await pdfDoc.embedFont(pdfLib.StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(pdfLib.StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(pdfLib.StandardFonts.Courier);
  const pages = pdfDoc.getPages();

  const imageCache = new Map<string, import("pdf-lib").PDFImage>();
  const embedImage = async (dataUrl: string) => {
    const cached = imageCache.get(dataUrl);
    if (cached) return cached;
    const decoded = decodeDataUrlBytes(dataUrl);
    if (!decoded) return null;
    const embedded = decoded.isPng
      ? await pdfDoc.embedPng(decoded.bytes)
      : await pdfDoc.embedJpg(decoded.bytes);
    imageCache.set(dataUrl, embedded);
    return embedded;
  };

  for (const field of fields) {
    const pageIdx = Math.min(Math.max(0, field.page - 1), pages.length - 1);
    const page = pages[pageIdx];
    const { width: pageW, height: pageH } = page.getSize();
    const x = Math.max(0, Math.min(1, field.x)) * pageW;
    const w = Math.max(12, Math.min(pageW - x, field.width * pageW));
    const h = Math.max(12, field.height * pageH);
    const y = pageH - Math.max(0, Math.min(1, field.y)) * pageH - h;

    if (field.type === "request-placeholder" || mode === "prepare-request") {
      page.drawRectangle({
        x,
        y,
        width: w,
        height: h,
        borderColor: pdfLib.rgb(0.216, 0.376, 0.976),
        borderWidth: 1.25,
        borderDashArray: [4, 3],
        color: pdfLib.rgb(0.855, 0.851, 0.984),
        opacity: 0.45,
      });
      const label = sanitizePdfText(field.label || ESIGN_FIELD_LABELS[field.type]);
      page.drawText(label, {
        x: x + 6,
        y: y + Math.max(4, (h - 9) / 2),
        size: Math.min(10, Math.max(7, h * 0.36)),
        font: fontBold,
        color: pdfLib.rgb(0.09, 0.086, 0.106),
      });
      continue;
    }

    if (field.type === "signature") {
      const imgUrl = field.imageDataUrl ?? signatureImageDataUrl;
      const embedded = imgUrl ? await embedImage(imgUrl) : null;
      if (embedded) {
        const dims = embedded.scaleToFit(w, h);
        page.drawImage(embedded, {
          x: x + (w - dims.width) / 2,
          y: y + (h - dims.height) / 2,
          width: dims.width,
          height: dims.height,
        });
      } else {
        const fallback = sanitizePdfText(field.value || signerName || "Signature");
        page.drawText(fallback, {
          x: x + 4,
          y: y + Math.max(4, (h - 14) / 2),
          size: Math.min(16, Math.max(9, h * 0.5)),
          font: fontBold,
          color: pdfLib.rgb(0.09, 0.086, 0.106),
        });
      }
      continue;
    }

    if (field.type === "initials") {
      const imgUrl = field.imageDataUrl;
      const embedded = imgUrl ? await embedImage(imgUrl) : null;
      if (embedded) {
        const dims = embedded.scaleToFit(w, h);
        page.drawImage(embedded, {
          x: x + (w - dims.width) / 2,
          y: y + (h - dims.height) / 2,
          width: dims.width,
          height: dims.height,
        });
      } else {
        const text = sanitizePdfText(field.value || deriveInitials(signerName) || "IN");
        page.drawText(text, {
          x: x + 4,
          y: y + Math.max(4, (h - 12) / 2),
          size: Math.min(14, Math.max(9, h * 0.48)),
          font: fontBold,
          color: pdfLib.rgb(0.09, 0.086, 0.106),
        });
      }
      continue;
    }

    if (field.type === "checkbox") {
      const side = Math.min(w, h, 18);
      const bx = x + (w - side) / 2;
      const by = y + (h - side) / 2;
      page.drawRectangle({
        x: bx,
        y: by,
        width: side,
        height: side,
        borderColor: pdfLib.rgb(0.09, 0.086, 0.106),
        borderWidth: 1.25,
        color: pdfLib.rgb(1, 1, 1),
      });
      if (field.checked !== false) {
        page.drawLine({
          start: { x: bx + side * 0.22, y: by + side * 0.5 },
          end: { x: bx + side * 0.44, y: by + side * 0.26 },
          thickness: 1.6,
          color: pdfLib.rgb(0.09, 0.086, 0.106),
        });
        page.drawLine({
          start: { x: bx + side * 0.44, y: by + side * 0.26 },
          end: { x: bx + side * 0.8, y: by + side * 0.78 },
          thickness: 1.6,
          color: pdfLib.rgb(0.09, 0.086, 0.106),
        });
      }
      continue;
    }

    const defaultVal =
      field.type === "date"
        ? signedAtIso.slice(0, 10)
        : field.label || "";
    const textVal = sanitizePdfText(field.value || defaultVal);
    if (textVal) {
      page.drawText(textVal, {
        x: x + 2,
        y: y + Math.max(3, (h - 11) / 2),
        size: Math.min(12, Math.max(8, h * 0.52)),
        font: fontRegular,
        color: pdfLib.rgb(0.09, 0.086, 0.106),
      });
    }
  }

  let auditPageAppended = false;
  if (mode === "fill-and-sign") {
    auditPageAppended = true;
    const auditPage = pdfDoc.addPage([612, 792]);
    const margin = 52;
    const contentW = 612 - margin * 2;
    let cursorY = 740;

    // Flat Cobalt top accent bar (zero gradients).
    auditPage.drawRectangle({
      x: 0,
      y: 786,
      width: 612,
      height: 6,
      color: pdfLib.rgb(0.216, 0.376, 0.976),
    });

    auditPage.drawText("Electronic Signature Audit Trail", {
      x: margin,
      y: cursorY,
      size: 20,
      font: fontBold,
      color: pdfLib.rgb(0.09, 0.086, 0.106),
    });
    cursorY -= 20;

    auditPage.drawText("Generated by Folio (local on-device signing)", {
      x: margin,
      y: cursorY,
      size: 10.5,
      font: fontRegular,
      color: pdfLib.rgb(0.32, 0.318, 0.369),
    });
    cursorY -= 24;

    auditPage.drawLine({
      start: { x: margin, y: cursorY },
      end: { x: margin + contentW, y: cursorY },
      thickness: 1,
      color: pdfLib.rgb(0.894, 0.902, 0.933),
    });
    cursorY -= 26;

    const rows: Array<[string, string]> = [
      ["Filename", sanitizePdfText(fileName)],
      ["Signer Name", sanitizePdfText(signerName.trim() || "Unspecified")],
      ...(signerEmail && signerEmail.trim()
        ? [["Signer Email", sanitizePdfText(signerEmail.trim())] as [string, string]]
        : []),
      ["Timestamp (UTC)", signedAtIso],
      ["Timestamp (Local)", sanitizePdfText(signedAtLocal)],
      ["Field Summary", `${fields.length} total (${formatFieldSummary(fields)})`],
    ];

    for (const [label, value] of rows) {
      auditPage.drawText(label, {
        x: margin,
        y: cursorY,
        size: 9.5,
        font: fontBold,
        color: pdfLib.rgb(0.408, 0.404, 0.463),
      });
      const wrapped = wrapText(value, contentW - 140, fontRegular, 10.5);
      wrapped.forEach((line, i) => {
        auditPage.drawText(line, {
          x: margin + 140,
          y: cursorY - i * 14,
          size: 10.5,
          font: fontRegular,
          color: pdfLib.rgb(0.09, 0.086, 0.106),
        });
      });
      cursorY -= Math.max(22, wrapped.length * 14 + 10);
    }

    cursorY -= 8;
    auditPage.drawText("Original PDF SHA-256 Digest", {
      x: margin,
      y: cursorY,
      size: 9.5,
      font: fontBold,
      color: pdfLib.rgb(0.408, 0.404, 0.463),
    });
    cursorY -= 18;
    auditPage.drawRectangle({
      x: margin,
      y: cursorY - 12,
      width: contentW,
      height: 28,
      color: pdfLib.rgb(0.945, 0.949, 0.965),
      borderColor: pdfLib.rgb(0.894, 0.902, 0.933),
      borderWidth: 1,
    });
    auditPage.drawText(sha256, {
      x: margin + 10,
      y: cursorY - 2,
      size: 8.5,
      font: fontMono,
      color: pdfLib.rgb(0.09, 0.086, 0.106),
    });
    cursorY -= 44;

    if (fields.length > 0) {
      auditPage.drawText("Applied Fields", {
        x: margin,
        y: cursorY,
        size: 10.5,
        font: fontBold,
        color: pdfLib.rgb(0.09, 0.086, 0.106),
      });
      cursorY -= 18;
      for (const field of fields.slice(0, 24)) {
        const desc = `${ESIGN_FIELD_LABELS[field.type]} on page ${field.page}${field.label ? ` (${sanitizePdfText(field.label)})` : ""}`;
        auditPage.drawText(`- ${desc}`, {
          x: margin + 8,
          y: cursorY,
          size: 9.5,
          font: fontRegular,
          color: pdfLib.rgb(0.24, 0.238, 0.28),
        });
        cursorY -= 14;
        if (cursorY < 130) break;
      }
      if (fields.length > 24) {
        auditPage.drawText(`...and ${fields.length - 24} more field(s).`, {
          x: margin + 8,
          y: cursorY,
          size: 9.5,
          font: fontRegular,
          color: pdfLib.rgb(0.408, 0.404, 0.463),
        });
      }
    }

    // Legal validity notice near bottom of audit trail page.
    auditPage.drawRectangle({
      x: margin,
      y: 56,
      width: contentW,
      height: 58,
      color: pdfLib.rgb(0.945, 0.949, 0.965),
      borderColor: pdfLib.rgb(0.855, 0.851, 0.984),
      borderWidth: 1,
    });
    const noticeLines = wrapText(ESIGN_LEGAL_NOTICE, contentW - 24, fontRegular, 9);
    noticeLines.forEach((line, i) => {
      auditPage.drawText(line, {
        x: margin + 12,
        y: 96 - i * 13,
        size: 9,
        font: fontRegular,
        color: pdfLib.rgb(0.24, 0.238, 0.28),
      });
    });
  }

  return {
    bytes: new Uint8Array(await pdfDoc.save()),
    sha256,
    signedAtIso,
    signedAtLocal,
    fieldCount: fields.length,
    auditPageAppended,
  };
}
