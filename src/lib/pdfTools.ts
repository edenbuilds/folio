// Clean-room PDF tools built solely on Folio's existing MIT pdf-lib and Apache-2.0 pdfjs-dist.
// Zero copyleft or proprietary code copied from any external repository.
import { PDFDocument, StandardFonts, degrees as pdfDegrees, rgb } from "pdf-lib";
import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { parsePageRanges } from "./pdfRanges";
import { readPageText } from "./pdfText";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export { parsePageRanges };

export async function mergePdfs(pdfBytesList: Uint8Array[]): Promise<Uint8Array> {
  if (pdfBytesList.length < 2) {
    throw new Error("Select at least two PDF files to merge.");
  }
  const merged = await PDFDocument.create();
  for (const bytes of pdfBytesList) {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: false });
    const copied = await merged.copyPages(src, src.getPageIndices());
    for (const page of copied) {
      merged.addPage(page);
    }
  }
  return merged.save({ useObjectStreams: true });
}

export async function splitPdf(pdfBytes: Uint8Array, pageRangeSpec: string): Promise<Uint8Array> {
  const src = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
  const parsed = parsePageRanges(pageRangeSpec, src.getPageCount());
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, parsed.indices);
  for (const page of copied) {
    out.addPage(page);
  }
  return out.save({ useObjectStreams: true });
}

export async function rotatePdfPages(
  pdfBytes: Uint8Array,
  pageIndices: number[],
  rotationDegrees: 90 | 180 | 270
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
  const pages = doc.getPages();
  const targets = pageIndices.length > 0 ? pageIndices : pages.map((_, i) => i);
  for (const idx of targets) {
    const page = pages[idx];
    if (!page) continue;
    const current = page.getRotation().angle;
    page.setRotation(pdfDegrees((current + rotationDegrees) % 360));
  }
  return doc.save({ useObjectStreams: true });
}

export async function deletePdfPages(
  pdfBytes: Uint8Array,
  pageIndices: number[]
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
  const count = doc.getPageCount();
  const unique = Array.from(new Set(pageIndices))
    .filter((i) => i >= 0 && i < count)
    .sort((a, b) => b - a);
  if (unique.length === 0) {
    throw new Error("No valid pages selected to delete.");
  }
  if (unique.length >= count) {
    throw new Error("Cannot delete every page of a PDF document.");
  }
  for (const idx of unique) {
    doc.removePage(idx);
  }
  return doc.save({ useObjectStreams: true });
}

export async function compressPdf(
  pdfBytes: Uint8Array
): Promise<{ bytes: Uint8Array; beforeSize: number; afterSize: number }> {
  const beforeSize = pdfBytes.byteLength;
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
  const bytes = await doc.save({ useObjectStreams: true, addDefaultPage: false });
  return {
    bytes,
    beforeSize,
    afterSize: bytes.byteLength,
  };
}

export async function watermarkPdf(
  pdfBytes: Uint8Array,
  text: string,
  opacity = 0.18
): Promise<Uint8Array> {
  const label = text.trim();
  if (!label) {
    throw new Error("Enter watermark text.");
  }
  const safeOpacity = Math.min(1, Math.max(0.02, opacity));
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    const shortest = Math.min(width, height);
    const fontSize = Math.max(18, Math.min(64, Math.round(shortest * 0.085)));
    const textWidth = font.widthOfTextAtSize(label, fontSize);
    const angleRad = Math.PI / 4;
    const x = width / 2 - (textWidth / 2) * Math.cos(angleRad) + (fontSize / 4) * Math.sin(angleRad);
    const y = height / 2 - (textWidth / 2) * Math.sin(angleRad) - (fontSize / 4) * Math.cos(angleRad);
    page.drawText(label, {
      x,
      y,
      size: fontSize,
      font,
      color: rgb(0.09, 0.09, 0.11),
      opacity: safeOpacity,
      rotate: pdfDegrees(45),
    });
  }
  return doc.save({ useObjectStreams: true });
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(",");
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const binary = atob(b64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function signPdf(
  pdfBytes: Uint8Array,
  pngDataUrl: string,
  pageIndex: number,
  placement: "bottom-right" | "bottom-left" | "bottom-center" = "bottom-right"
): Promise<Uint8Array> {
  if (!pngDataUrl.startsWith("data:image/png")) {
    throw new Error("Signature must be a PNG image.");
  }
  const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: false });
  const pages = doc.getPages();
  if (pageIndex < 0 || pageIndex >= pages.length) {
    throw new Error(`Page ${pageIndex + 1} is out of range (document has ${pages.length} pages).`);
  }
  const page = pages[pageIndex];
  const imgBytes = dataUrlToBytes(pngDataUrl);
  const pngImage = await doc.embedPng(imgBytes);
  const { width, height } = page.getSize();
  const maxW = Math.min(200, width * 0.34);
  const maxH = Math.min(72, height * 0.12);
  const scale = Math.min(maxW / pngImage.width, maxH / pngImage.height, 1);
  const drawW = pngImage.width * scale;
  const drawH = pngImage.height * scale;
  const marginX = 36;
  const marginY = 36;
  let x = width - drawW - marginX;
  if (placement === "bottom-left") {
    x = marginX;
  } else if (placement === "bottom-center") {
    x = (width - drawW) / 2;
  }
  page.drawImage(pngImage, {
    x,
    y: marginY,
    width: drawW,
    height: drawH,
  });
  return doc.save({ useObjectStreams: true });
}

export async function imagesToPdf(
  images: Array<{ bytes: Uint8Array; mime: string }>
): Promise<Uint8Array> {
  if (images.length === 0) {
    throw new Error("Select at least one PNG or JPEG image.");
  }
  const doc = await PDFDocument.create();
  for (const img of images) {
    const mime = img.mime.toLowerCase();
    let embedded;
    if (mime.includes("png")) {
      embedded = await doc.embedPng(img.bytes);
    } else if (mime.includes("jpeg") || mime.includes("jpg")) {
      embedded = await doc.embedJpg(img.bytes);
    } else {
      throw new Error(`Unsupported image format "${img.mime}". Use PNG or JPEG.`);
    }
    const pageW = embedded.width;
    const pageH = embedded.height;
    const page = doc.addPage([pageW, pageH]);
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: pageW,
      height: pageH,
    });
  }
  return doc.save({ useObjectStreams: true });
}

export async function extractPdfText(pdfBytes: Uint8Array): Promise<string> {
  const task = pdfjsLib.getDocument({ data: pdfBytes.slice() });
  const doc = await task.promise;
  try {
    const chunks: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const text = await readPageText(page.streamTextContent());
      chunks.push(`--- Page ${i} ---\n${text.trim()}`);
    }
    return chunks.join("\n\n");
  } finally {
    await doc.destroy();
  }
}

export async function renderPdfPagesToPngs(
  pdfBytes: Uint8Array,
  pageIndices: number[],
  scale = 1.5
): Promise<Array<{ page: number; dataUrl: string }>> {
  const safeScale = Math.min(3, Math.max(0.5, scale));
  const task = pdfjsLib.getDocument({ data: pdfBytes.slice() });
  const doc = await task.promise;
  try {
    const targets =
      pageIndices.length > 0
        ? pageIndices
        : Array.from({ length: doc.numPages }, (_, i) => i);
    const results: Array<{ page: number; dataUrl: string }> = [];
    for (const idx of targets) {
      const pageNum = idx + 1;
      if (pageNum < 1 || pageNum > doc.numPages) continue;
      const page = await doc.getPage(pageNum);
      const viewport = page.getViewport({ scale: safeScale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Could not create 2D canvas context.");
      }
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      results.push({ page: pageNum, dataUrl: canvas.toDataURL("image/png") });
    }
    return results;
  } finally {
    await doc.destroy();
  }
}
