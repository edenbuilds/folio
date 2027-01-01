import { createLowlight } from "lowlight";
import type { Editor } from "@tiptap/react";
import type { LanguageFn } from "highlight.js";

/**
 * Shared empty lowlight registry.
 * Languages are loaded lazily via dynamic imports so neither the initial app bundle
 * nor the TiptapEditor chunk carries all highlight.js grammars.
 *
 * Wraps `highlight()` so it never throws when another viewer (such as RichHtmlViewer)
 * registers a language on the global highlight.js singleton before our lazy registry
 * finishes loading that grammar. CodeBlockLowlight checks that global singleton too.
 */
const rawLowlight = createLowlight();
export const lazyLowlight: typeof rawLowlight = {
  ...rawLowlight,
  highlight(language, value, options) {
    if (rawLowlight.registered(language)) {
      return rawLowlight.highlight(language, value, options);
    }
    const normalized = normalizeLanguage(language);
    if (normalized && rawLowlight.registered(normalized)) {
      return rawLowlight.highlight(normalized, value, options);
    }
    return {
      type: "root",
      children: [],
      data: { language: undefined, relevance: 0 },
    };
  },
};

const LANGUAGE_ALIASES: Record<string, string> = {
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "typescript",
  py: "python",
  rb: "ruby",
  sh: "bash",
  zsh: "bash",
  shell: "bash",
  yml: "yaml",
  md: "markdown",
  html: "xml",
  svg: "xml",
  rs: "rust",
  kt: "kotlin",
  cs: "csharp",
  "c++": "cpp",
  cc: "cpp",
  objc: "objectivec",
  dockerfile: "dockerfile",
  json: "json",
  css: "css",
  scss: "scss",
  sql: "sql",
  go: "go",
  java: "java",
  swift: "swift",
  php: "php",
  c: "c",
  cpp: "cpp",
  diff: "diff",
  ini: "ini",
  toml: "ini",
  graphql: "graphql",
};

const LANGUAGE_LOADERS: Record<string, () => Promise<{ default: LanguageFn }>> = {
  javascript: () => import("highlight.js/lib/languages/javascript"),
  typescript: () => import("highlight.js/lib/languages/typescript"),
  python: () => import("highlight.js/lib/languages/python"),
  rust: () => import("highlight.js/lib/languages/rust"),
  go: () => import("highlight.js/lib/languages/go"),
  bash: () => import("highlight.js/lib/languages/bash"),
  json: () => import("highlight.js/lib/languages/json"),
  yaml: () => import("highlight.js/lib/languages/yaml"),
  xml: () => import("highlight.js/lib/languages/xml"),
  css: () => import("highlight.js/lib/languages/css"),
  scss: () => import("highlight.js/lib/languages/scss"),
  sql: () => import("highlight.js/lib/languages/sql"),
  markdown: () => import("highlight.js/lib/languages/markdown"),
  java: () => import("highlight.js/lib/languages/java"),
  kotlin: () => import("highlight.js/lib/languages/kotlin"),
  swift: () => import("highlight.js/lib/languages/swift"),
  c: () => import("highlight.js/lib/languages/c"),
  cpp: () => import("highlight.js/lib/languages/cpp"),
  csharp: () => import("highlight.js/lib/languages/csharp"),
  ruby: () => import("highlight.js/lib/languages/ruby"),
  php: () => import("highlight.js/lib/languages/php"),
  diff: () => import("highlight.js/lib/languages/diff"),
  dockerfile: () => import("highlight.js/lib/languages/dockerfile"),
  ini: () => import("highlight.js/lib/languages/ini"),
  graphql: () => import("highlight.js/lib/languages/graphql"),
  objectivec: () => import("highlight.js/lib/languages/objectivec"),
};

const loadedLanguages = new Set<string>();
const inflightLoads = new Map<string, Promise<boolean>>();

function normalizeLanguage(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const clean = raw.trim().toLowerCase();
  if (!clean) return null;
  const mapped = LANGUAGE_ALIASES[clean] ?? clean;
  return LANGUAGE_LOADERS[mapped] ? mapped : null;
}

export async function ensureLanguageLoaded(raw: string | undefined | null): Promise<boolean> {
  const lang = normalizeLanguage(raw);
  if (!lang) return false;
  if (loadedLanguages.has(lang)) return true;
  const existing = inflightLoads.get(lang);
  if (existing) return existing;

  const loader = LANGUAGE_LOADERS[lang];
  const promise = loader()
    .then((mod) => {
      if (mod?.default) {
        lazyLowlight.register(lang, mod.default);
        // Also register common short aliases pointing to the loaded grammar.
        for (const [alias, target] of Object.entries(LANGUAGE_ALIASES)) {
          if (target === lang && alias !== lang) {
            lazyLowlight.registerAlias(lang, [alias]);
          }
        }
        loadedLanguages.add(lang);
        return true;
      }
      return false;
    })
    .catch(() => false)
    .finally(() => {
      inflightLoads.delete(lang);
    });

  inflightLoads.set(lang, promise);
  return promise;
}

/** Scans code blocks in the editor doc and lazily loads any missing grammars. */
export function loadCodeBlockLanguages(editor: Editor): void {
  const langs = new Set<string>();
  editor.state.doc.descendants((node) => {
    if (node.type.name === "codeBlock" && typeof node.attrs.language === "string") {
      const normalized = normalizeLanguage(node.attrs.language);
      if (normalized && !loadedLanguages.has(normalized)) {
        langs.add(normalized);
      }
    }
  });
  if (langs.size === 0) return;

  void Promise.all(Array.from(langs).map((lang) => ensureLanguageLoaded(lang))).then((results) => {
    if (results.some(Boolean) && !editor.isDestroyed) {
      // Touch the first codeBlock node without adding history or marking dirty so
      // CodeBlockLowlight's LowlightPlugin recomputes decorations for the newly loaded grammar.
      let codeBlockPos: number | null = null;
      let codeBlockAttrs: Record<string, unknown> | null = null;
      editor.state.doc.descendants((node, pos) => {
        if (codeBlockPos === null && node.type.name === "codeBlock") {
          codeBlockPos = pos;
          codeBlockAttrs = { ...node.attrs };
          return false;
        }
        return true;
      });
      if (codeBlockPos !== null && codeBlockAttrs !== null) {
        const tr = editor.state.tr
          .setNodeMarkup(codeBlockPos, undefined, codeBlockAttrs)
          .setMeta("addToHistory", false)
          .setMeta("lowlightRefresh", true);
        editor.view.dispatch(tr);
      }
    }
  });
}

export const COMMON_CODE_LANGUAGES = [
  "typescript",
  "javascript",
  "python",
  "rust",
  "go",
  "bash",
  "json",
  "yaml",
  "css",
  "sql",
  "html",
  "markdown",
] as const;
