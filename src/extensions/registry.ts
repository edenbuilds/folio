import type { DocKind } from "../types/document";
import { THEME_PRESETS, type ThemePreset } from "../themes/presets";

export interface FolioCommand {
  id: string;
  label: string;
  shortcut?: string;
  run: () => void;
}

export interface FolioExporter {
  id: string;
  label: string;
  formats: DocKind[];
}

export interface FolioExtension {
  id: string;
  name: string;
  description: string;
  themes?: ThemePreset[];
  exporters?: FolioExporter[];
  commands?: FolioCommand[];
}

const registry = new Map<string, FolioExtension>();

export function registerExtension(ext: FolioExtension): void {
  registry.set(ext.id, ext);
}

export function listExtensions(): FolioExtension[] {
  return Array.from(registry.values());
}

// Built-in headless core extensions (mirrors Tiptap's modular extension thesis).
registerExtension({
  id: "folio.themes.editorial",
  name: "Editorial Theme Pack",
  description: "Six CSS-variable presets with scoped custom CSS override support.",
  themes: THEME_PRESETS,
});

registerExtension({
  id: "folio.export.styled-html",
  name: "Styled HTML Exporter",
  description: "Copies inline-styled HTML safe for Mail, Notion, Substack, and WeChat.",
  exporters: [
    { id: "copy-styled-html", label: "Copy Styled HTML", formats: ["markdown", "docx"] },
    { id: "print-pdf", label: "Print / Save PDF", formats: ["markdown", "docx", "pdf"] },
  ],
});

registerExtension({
  id: "folio.renderer.math-diagrams",
  name: "Lazy KaTeX & Mermaid",
  description: "Code-split math and diagram renderers loaded only when detected in a document.",
});

registerExtension({
  id: "folio.editor.tiptap",
  name: "Lazy Tiptap Draft Mode",
  description: "Optional headless ProseMirror editor loaded only when pressing Cmd+E on Markdown.",
});
