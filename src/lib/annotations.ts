export type AnnotationType =
  | "highlight"
  | "underline"
  | "strike"
  | "note"
  | "freetext"
  | "shape"
  | "ink";

export type ShapeKind = "rect" | "arrow";

export interface AnnotationPoint {
  /** Normalized X coordinate in [0, 1] relative to page/surface width. */
  x: number;
  /** Normalized Y coordinate in [0, 1] relative to page/surface height (top-left origin). */
  y: number;
}

export interface AnnotationRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FolioAnnotation {
  id: string;
  type: AnnotationType;
  /** 1-based page number for PDFs (defaults to 1 for non-PDFs). */
  page: number;
  color: string;
  /** Normalized bounding box (top-left origin). */
  rect: AnnotationRect;
  /** Selected or entered text associated with the annotation. */
  text?: string;
  /** Comment body for notes or callouts. */
  comment?: string;
  /** Heading or context anchor for non-PDF jump-to-annotation. */
  anchorId?: string;
  /** Shape variant when type === "shape". */
  shapeKind?: ShapeKind;
  /** Freehand polyline points when type === "ink". */
  points?: AnnotationPoint[];
  createdAt: string;
  author?: string;
}

export interface AnnotationHistoryState {
  present: FolioAnnotation[];
  past: FolioAnnotation[][];
  future: FolioAnnotation[][];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AnnotationExportEnvelope {
  schema: "folio-notes/v1";
  fileName: string;
  filePath?: string | null;
  exportedAt: string;
  annotations: FolioAnnotation[];
}

export const SIDECAR_KEY_PREFIX = "folio.annotations.v1:";
export const MAX_ANNOTATION_HISTORY = 30;

export const ANNOTATION_TYPES: readonly AnnotationType[] = [
  "highlight",
  "underline",
  "strike",
  "note",
  "freetext",
  "shape",
  "ink",
] as const;

export const ANNOTATION_TYPE_LABELS: Record<AnnotationType, string> = {
  highlight: "Highlight",
  underline: "Underline",
  strike: "Strike",
  note: "Note",
  freetext: "Text",
  shape: "Shape",
  ink: "Ink",
};

export function createAnnotationId(prefix = "ann"): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function createAnnotationHistory(initial: FolioAnnotation[] = []): AnnotationHistoryState {
  return { present: initial, past: [], future: [] };
}

export function pushAnnotationHistory(
  history: AnnotationHistoryState,
  next: FolioAnnotation[]
): AnnotationHistoryState {
  return {
    present: next,
    past: [...history.past.slice(-(MAX_ANNOTATION_HISTORY - 1)), history.present],
    future: [],
  };
}

export function undoAnnotationHistory(history: AnnotationHistoryState): AnnotationHistoryState {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    present: previous,
    past: history.past.slice(0, -1),
    future: [history.present, ...history.future.slice(0, MAX_ANNOTATION_HISTORY - 1)],
  };
}

export function redoAnnotationHistory(history: AnnotationHistoryState): AnnotationHistoryState {
  if (history.future.length === 0) return history;
  const next = history.future[0];
  return {
    present: next,
    past: [...history.past.slice(-(MAX_ANNOTATION_HISTORY - 1)), history.present],
    future: history.future.slice(1),
  };
}

export function addAnnotation(
  list: FolioAnnotation[],
  annotation: FolioAnnotation
): FolioAnnotation[] {
  return [...list, annotation];
}

export function updateAnnotation(
  list: FolioAnnotation[],
  id: string,
  patch: Partial<Omit<FolioAnnotation, "id">>
): FolioAnnotation[] {
  return list.map((item) => (item.id === id ? { ...item, ...patch } : item));
}

export function removeAnnotation(list: FolioAnnotation[], id: string): FolioAnnotation[] {
  return list.filter((item) => item.id !== id);
}

export function filterAnnotations(
  list: FolioAnnotation[],
  typeFilter: AnnotationType | "all"
): FolioAnnotation[] {
  if (typeFilter === "all") return list;
  return list.filter((item) => item.type === typeFilter);
}

export function sidecarStorageKey(filePath: string): string {
  return `${SIDECAR_KEY_PREFIX}${filePath.trim()}`;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isValidAnnotation(raw: unknown): raw is FolioAnnotation {
  if (!raw || typeof raw !== "object") return false;
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate.id !== "string" || !candidate.id) return false;
  if (
    typeof candidate.type !== "string" ||
    !(ANNOTATION_TYPES as readonly string[]).includes(candidate.type)
  ) {
    return false;
  }
  if (!isFiniteNumber(candidate.page) || candidate.page < 1) return false;
  if (typeof candidate.color !== "string" || !candidate.color) return false;
  if (typeof candidate.createdAt !== "string") return false;
  const rect = candidate.rect as Record<string, unknown> | undefined;
  if (
    !rect ||
    !isFiniteNumber(rect.x) ||
    !isFiniteNumber(rect.y) ||
    !isFiniteNumber(rect.width) ||
    !isFiniteNumber(rect.height)
  ) {
    return false;
  }
  return true;
}

export function loadSidecarAnnotations(
  filePath: string,
  storage: StorageLike | null = getDefaultStorage()
): FolioAnnotation[] {
  if (!storage || !filePath.trim()) return [];
  try {
    const raw = storage.getItem(sidecarStorageKey(filePath));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && Array.isArray((parsed as { annotations?: unknown }).annotations)
        ? (parsed as { annotations: unknown[] }).annotations
        : [];
    return list.filter(isValidAnnotation);
  } catch {
    return [];
  }
}

export function saveSidecarAnnotations(
  filePath: string,
  annotations: FolioAnnotation[],
  storage: StorageLike | null = getDefaultStorage()
): boolean {
  if (!storage || !filePath.trim()) return false;
  try {
    const key = sidecarStorageKey(filePath);
    if (annotations.length === 0) {
      storage.removeItem(key);
    } else {
      storage.setItem(key, JSON.stringify(annotations));
    }
    return true;
  } catch {
    return false;
  }
}

export function serializeAnnotationsJson(
  fileName: string,
  annotations: FolioAnnotation[],
  filePath?: string | null
): string {
  const payload: AnnotationExportEnvelope = {
    schema: "folio-notes/v1",
    fileName,
    filePath: filePath ?? null,
    exportedAt: new Date().toISOString(),
    annotations,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseAnnotationsJson(raw: string): FolioAnnotation[] {
  const parsed = JSON.parse(raw) as unknown;
  if (Array.isArray(parsed)) {
    const valid = parsed.filter(isValidAnnotation);
    if (parsed.length > 0 && valid.length === 0) {
      throw new Error("No valid annotations found in JSON file.");
    }
    return valid;
  }
  if (
    parsed &&
    typeof parsed === "object" &&
    Array.isArray((parsed as { annotations?: unknown }).annotations)
  ) {
    const arr = (parsed as { annotations: unknown[] }).annotations;
    const valid = arr.filter(isValidAnnotation);
    if (arr.length > 0 && valid.length === 0) {
      throw new Error("No valid annotations found in .folio-notes.json file.");
    }
    return valid;
  }
  throw new Error("Invalid annotations file format. Expected a .folio-notes.json object or array.");
}

export function formatAnnotationsMarkdown(
  fileName: string,
  annotations: FolioAnnotation[]
): string {
  const lines: string[] = [];
  lines.push(`# Annotations: ${fileName}`);
  lines.push("");
  if (annotations.length === 0) {
    lines.push("No annotations.");
    return lines.join("\n");
  }
  for (const ann of annotations) {
    const label = ANNOTATION_TYPE_LABELS[ann.type];
    const loc = ann.anchorId ? `Section: ${ann.anchorId}` : `Page ${ann.page}`;
    lines.push(`- **${label}** (${loc})`);
    if (ann.text && ann.text.trim()) {
      lines.push(`  > ${ann.text.trim().replace(/\n+/g, " ")}`);
    }
    if (ann.comment && ann.comment.trim()) {
      lines.push(`  Note: ${ann.comment.trim()}`);
    }
  }
  return lines.join("\n");
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace("#", "").trim();
  const normalized =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean;
  const num = parseInt(normalized, 16);
  if (Number.isNaN(num)) return [0.09, 0.086, 0.106];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function sanitizePdfText(input: string): string {
  return input
    .replace(/\u2014/g, "-")
    .replace(/\u2013/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2026/g, "...")
    .replace(/[^\x20-\x7e\xa0-\xff\n]/g, " ");
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function toPdfRect(rect: AnnotationRect, pageWidth: number, pageHeight: number) {
  const x1 = clamp01(rect.x) * pageWidth;
  const x2 = clamp01(rect.x + rect.width) * pageWidth;
  const yTop = (1 - clamp01(rect.y)) * pageHeight;
  const yBottom = (1 - clamp01(rect.y + rect.height)) * pageHeight;
  return {
    llx: Math.min(x1, x2),
    lly: Math.min(yTop, yBottom),
    urx: Math.max(x1, x2),
    ury: Math.max(yTop, yBottom),
    width: Math.max(1, Math.abs(x2 - x1)),
    height: Math.max(1, Math.abs(yTop - yBottom)),
  };
}

function formatNum(n: number): string {
  return Number.isFinite(n) ? n.toFixed(2) : "0";
}

function buildAppearanceStream(
  pdfLib: typeof import("pdf-lib"),
  context: import("pdf-lib").PDFContext,
  width: number,
  height: number,
  content: string,
  extra?: { opacity?: number; fontRef?: import("pdf-lib").PDFRef }
) {
  const resourcesObj: Record<string, import("pdf-lib").PDFObject> = {};
  if (extra?.opacity !== undefined) {
    resourcesObj.ExtGState = context.obj({
      GS1: context.obj({
        Type: pdfLib.PDFName.of("ExtGState"),
        ca: extra.opacity,
        CA: extra.opacity,
      }),
    });
  }
  if (extra?.fontRef) {
    resourcesObj.Font = context.obj({
      F1: extra.fontRef,
    });
  }
  const stream = context.flateStream(content, {
    Type: pdfLib.PDFName.of("XObject"),
    Subtype: pdfLib.PDFName.of("Form"),
    FormType: 1,
    BBox: context.obj([0, 0, width, height]),
    Resources: context.obj(resourcesObj),
  });
  return context.register(stream);
}

/**
 * Burns annotations into standard PDF annotation dictionaries (/Annots) with
 * proper normal appearance streams (/AP /N) so Preview, Acrobat, and pdf.js
 * all render them reliably.
 */
export async function burnPdfAnnotations(
  pdfBytes: Uint8Array,
  annotations: FolioAnnotation[]
): Promise<Uint8Array> {
  if (annotations.length === 0) return pdfBytes;
  const pdfLib = await import("pdf-lib");
  const pdfDoc = await pdfLib.PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(pdfLib.StandardFonts.Helvetica);
  const context = pdfDoc.context;
  const pages = pdfDoc.getPages();

  for (const ann of annotations) {
    const pageIdx = Math.min(Math.max(0, ann.page - 1), pages.length - 1);
    const page = pages[pageIdx];
    const { width: pageW, height: pageH } = page.getSize();
    const box = toPdfRect(ann.rect, pageW, pageH);
    const [r, g, b] = hexToRgbTuple(ann.color);
    const colorArr = context.obj([r, g, b]);
    const rectArr = context.obj([box.llx, box.lly, box.urx, box.ury]);
    const contents = sanitizePdfText(ann.comment || ann.text || "");

    const existingAnnots = page.node.lookupMaybe(
      pdfLib.PDFName.of("Annots"),
      pdfLib.PDFArray
    );
    const annotsArray = existingAnnots ?? context.obj([]);
    if (!existingAnnots) {
      page.node.set(pdfLib.PDFName.of("Annots"), annotsArray);
    }

    if (ann.type === "highlight") {
      const quad = context.obj([
        box.llx, box.ury,
        box.urx, box.ury,
        box.llx, box.lly,
        box.urx, box.lly,
      ]);
      const apContent = [
        "q",
        "/GS1 gs",
        `${formatNum(r)} ${formatNum(g)} ${formatNum(b)} rg`,
        `0 0 ${formatNum(box.width)} ${formatNum(box.height)} re f`,
        "Q",
      ].join("\n");
      const apRef = buildAppearanceStream(pdfLib, context, box.width, box.height, apContent, {
        opacity: 0.36,
      });
      const dict = context.obj({
        Type: pdfLib.PDFName.of("Annot"),
        Subtype: pdfLib.PDFName.of("Highlight"),
        Rect: rectArr,
        QuadPoints: quad,
        C: colorArr,
        CA: 0.36,
        F: 4,
        T: pdfLib.PDFString.of(sanitizePdfText(ann.author || "Folio")),
        Contents: pdfLib.PDFString.of(contents),
        AP: context.obj({ N: apRef }),
      });
      annotsArray.push(context.register(dict));
      continue;
    }

    if (ann.type === "underline" || ann.type === "strike") {
      const subtype = ann.type === "underline" ? "Underline" : "StrikeOut";
      const lineY = ann.type === "underline" ? 1.5 : box.height / 2;
      const quad = context.obj([
        box.llx, box.ury,
        box.urx, box.ury,
        box.llx, box.lly,
        box.urx, box.lly,
      ]);
      const apContent = [
        "q",
        `${formatNum(r)} ${formatNum(g)} ${formatNum(b)} RG`,
        "1.6 w",
        `0 ${formatNum(lineY)} m ${formatNum(box.width)} ${formatNum(lineY)} l S`,
        "Q",
      ].join("\n");
      const apRef = buildAppearanceStream(pdfLib, context, box.width, box.height, apContent);
      const dict = context.obj({
        Type: pdfLib.PDFName.of("Annot"),
        Subtype: pdfLib.PDFName.of(subtype),
        Rect: rectArr,
        QuadPoints: quad,
        C: colorArr,
        F: 4,
        T: pdfLib.PDFString.of(sanitizePdfText(ann.author || "Folio")),
        Contents: pdfLib.PDFString.of(contents),
        AP: context.obj({ N: apRef }),
      });
      annotsArray.push(context.register(dict));
      continue;
    }

    if (ann.type === "note") {
      const noteSize = 18;
      const noteRect = context.obj([box.llx, box.ury - noteSize, box.llx + noteSize, box.ury]);
      const apContent = [
        "q",
        `${formatNum(r)} ${formatNum(g)} ${formatNum(b)} rg`,
        `0.09 0.086 0.106 RG`,
        "1 w",
        `1 1 ${noteSize - 2} ${noteSize - 2} re B`,
        "0.09 0.086 0.106 rg",
        `4 ${noteSize - 6} ${noteSize - 8} 1.4 re f`,
        `4 ${noteSize - 10} ${noteSize - 10} 1.4 re f`,
        "Q",
      ].join("\n");
      const apRef = buildAppearanceStream(pdfLib, context, noteSize, noteSize, apContent);
      const dict = context.obj({
        Type: pdfLib.PDFName.of("Annot"),
        Subtype: pdfLib.PDFName.of("Text"),
        Rect: noteRect,
        C: colorArr,
        Name: pdfLib.PDFName.of("Note"),
        F: 4,
        T: pdfLib.PDFString.of(sanitizePdfText(ann.author || "Folio")),
        Contents: pdfLib.PDFString.of(contents || "Note"),
        AP: context.obj({ N: apRef }),
      });
      annotsArray.push(context.register(dict));
      continue;
    }

    if (ann.type === "freetext") {
      const label = sanitizePdfText(ann.text || ann.comment || "Note");
      const fontSize = 12;
      const textWidth = Math.max(box.width, font.widthOfTextAtSize(label, fontSize) + 8);
      const textHeight = Math.max(box.height, fontSize + 8);
      const ftRect = context.obj([box.llx, box.ury - textHeight, box.llx + textWidth, box.ury]);
      const escaped = label.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
      const apContent = [
        "q",
        "BT",
        "/F1 12 Tf",
        `${formatNum(r)} ${formatNum(g)} ${formatNum(b)} rg`,
        `4 ${formatNum(textHeight - fontSize - 2)} Td`,
        `(${escaped}) Tj`,
        "ET",
        "Q",
      ].join("\n");
      const apRef = buildAppearanceStream(pdfLib, context, textWidth, textHeight, apContent, {
        fontRef: font.ref,
      });
      const dict = context.obj({
        Type: pdfLib.PDFName.of("Annot"),
        Subtype: pdfLib.PDFName.of("FreeText"),
        Rect: ftRect,
        C: colorArr,
        DA: pdfLib.PDFString.of(`${formatNum(r)} ${formatNum(g)} ${formatNum(b)} rg /Helv 12 Tf`),
        F: 4,
        T: pdfLib.PDFString.of(sanitizePdfText(ann.author || "Folio")),
        Contents: pdfLib.PDFString.of(label),
        AP: context.obj({ N: apRef }),
      });
      annotsArray.push(context.register(dict));
      continue;
    }

    if (ann.type === "shape") {
      const isArrow = ann.shapeKind === "arrow";
      if (isArrow) {
        const x1 = clamp01(ann.rect.x) * pageW;
        const y1 = (1 - clamp01(ann.rect.y)) * pageH;
        const x2 = clamp01(ann.rect.x + ann.rect.width) * pageW;
        const y2 = (1 - clamp01(ann.rect.y + ann.rect.height)) * pageH;
        const pad = 8;
        const llx = Math.min(x1, x2) - pad;
        const lly = Math.min(y1, y2) - pad;
        const urx = Math.max(x1, x2) + pad;
        const ury = Math.max(y1, y2) + pad;
        const lx1 = x1 - llx;
        const ly1 = y1 - lly;
        const lx2 = x2 - llx;
        const ly2 = y2 - lly;
        const angle = Math.atan2(ly2 - ly1, lx2 - lx1);
        const head = 8;
        const hx1 = lx2 - head * Math.cos(angle - Math.PI / 6);
        const hy1 = ly2 - head * Math.sin(angle - Math.PI / 6);
        const hx2 = lx2 - head * Math.cos(angle + Math.PI / 6);
        const hy2 = ly2 - head * Math.sin(angle + Math.PI / 6);
        const apContent = [
          "q",
          `${formatNum(r)} ${formatNum(g)} ${formatNum(b)} RG`,
          "2 w",
          "1 J 1 j",
          `${formatNum(lx1)} ${formatNum(ly1)} m ${formatNum(lx2)} ${formatNum(ly2)} l S`,
          `${formatNum(hx1)} ${formatNum(hy1)} m ${formatNum(lx2)} ${formatNum(ly2)} l ${formatNum(hx2)} ${formatNum(hy2)} l S`,
          "Q",
        ].join("\n");
        const apRef = buildAppearanceStream(
          pdfLib,
          context,
          Math.max(1, urx - llx),
          Math.max(1, ury - lly),
          apContent
        );
        const dict = context.obj({
          Type: pdfLib.PDFName.of("Annot"),
          Subtype: pdfLib.PDFName.of("Line"),
          Rect: context.obj([llx, lly, urx, ury]),
          L: context.obj([x1, y1, x2, y2]),
          LE: context.obj([pdfLib.PDFName.of("None"), pdfLib.PDFName.of("OpenArrow")]),
          C: colorArr,
          BS: context.obj({ W: 2 }),
          F: 4,
          T: pdfLib.PDFString.of(sanitizePdfText(ann.author || "Folio")),
          Contents: pdfLib.PDFString.of(contents),
          AP: context.obj({ N: apRef }),
        });
        annotsArray.push(context.register(dict));
      } else {
        const stroke = 2;
        const apContent = [
          "q",
          `${formatNum(r)} ${formatNum(g)} ${formatNum(b)} RG`,
          `${stroke} w`,
          `${stroke / 2} ${stroke / 2} ${formatNum(Math.max(1, box.width - stroke))} ${formatNum(Math.max(1, box.height - stroke))} re S`,
          "Q",
        ].join("\n");
        const apRef = buildAppearanceStream(pdfLib, context, box.width, box.height, apContent);
        const dict = context.obj({
          Type: pdfLib.PDFName.of("Annot"),
          Subtype: pdfLib.PDFName.of("Square"),
          Rect: rectArr,
          C: colorArr,
          BS: context.obj({ W: stroke }),
          F: 4,
          T: pdfLib.PDFString.of(sanitizePdfText(ann.author || "Folio")),
          Contents: pdfLib.PDFString.of(contents),
          AP: context.obj({ N: apRef }),
        });
        annotsArray.push(context.register(dict));
      }
      continue;
    }

    if (ann.type === "ink" && ann.points && ann.points.length >= 2) {
      const pdfPts = ann.points.map((pt) => ({
        x: clamp01(pt.x) * pageW,
        y: (1 - clamp01(pt.y)) * pageH,
      }));
      const pad = 4;
      const llx = Math.min(...pdfPts.map((p) => p.x)) - pad;
      const lly = Math.min(...pdfPts.map((p) => p.y)) - pad;
      const urx = Math.max(...pdfPts.map((p) => p.x)) + pad;
      const ury = Math.max(...pdfPts.map((p) => p.y)) + pad;
      const flatInk: number[] = [];
      for (const pt of pdfPts) {
        flatInk.push(pt.x, pt.y);
      }
      const pathOps = pdfPts
        .map((pt, i) => `${formatNum(pt.x - llx)} ${formatNum(pt.y - lly)} ${i === 0 ? "m" : "l"}`)
        .join(" ");
      const apContent = [
        "q",
        `${formatNum(r)} ${formatNum(g)} ${formatNum(b)} RG`,
        "2 w",
        "1 J 1 j",
        `${pathOps} S`,
        "Q",
      ].join("\n");
      const apRef = buildAppearanceStream(
        pdfLib,
        context,
        Math.max(1, urx - llx),
        Math.max(1, ury - lly),
        apContent
      );
      const dict = context.obj({
        Type: pdfLib.PDFName.of("Annot"),
        Subtype: pdfLib.PDFName.of("Ink"),
        Rect: context.obj([llx, lly, urx, ury]),
        InkList: context.obj([context.obj(flatInk)]),
        C: colorArr,
        BS: context.obj({ W: 2 }),
        F: 4,
        T: pdfLib.PDFString.of(sanitizePdfText(ann.author || "Folio")),
        Contents: pdfLib.PDFString.of(contents),
        AP: context.obj({ N: apRef }),
      });
      annotsArray.push(context.register(dict));
    }
  }

  return new Uint8Array(await pdfDoc.save());
}
