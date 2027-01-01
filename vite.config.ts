import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function katexWoff2OnlyPlugin(): Plugin {
  return {
    name: "folio-katex-woff2-only",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("katex") || !id.split("?")[0].endsWith(".css")) {
        return null;
      }
      const rewritten = code.replace(
        /(@font-face\s*\{[^}]*?src\s*:\s*)([^;}]+)/g,
        (match, prefix: string, srcList: string) => {
          const woff2Sources = srcList
            .split(",")
            .map((part) => part.trim())
            .filter((part) => /\.woff2(\b|[?#])/i.test(part));
          if (woff2Sources.length === 0) return match;
          return `${prefix}${woff2Sources.join(",")}`;
        }
      );
      return rewritten === code ? null : { code: rewritten, map: null };
    },
    generateBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (/\.(ttf|woff)$/i.test(fileName)) {
          delete bundle[fileName];
        }
      }
    },
  };
}

function officeKitSlimPlugin(): Plugin {
  const STUB_FONTS = "\0folio-officekit-stub-fonts";
  const STUB_EMPTY = "\0folio-officekit-stub-empty";
  const OFFICEKIT_DIR = "@extend-ai/react-xlsx/dist/";
  const EMPTY_DYNAMIC_RE =
    /^\.\/(?:carlito|arimo|tinos|cousine)-data-[^/]+\.js$|^\.\/(?:full|browser|loader)-[^/]+\.js$/;

  return {
    name: "folio-officekit-slim",
    enforce: "pre",
    buildStart() {
      const src = path.resolve(
        "node_modules/@extend-ai/react-xlsx/dist/duke_sheets_wasm_bg.wasm"
      );
      const dst = path.resolve("src-tauri/resources/duke_sheets_wasm_bg.wasm.xz");
      if (!fs.existsSync(src)) return;
      const stale =
        !fs.existsSync(dst) ||
        fs.statSync(dst).mtimeMs < fs.statSync(src).mtimeMs;
      if (stale) {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        const compressed = execFileSync("xz", ["-9e", "-c", src], {
          maxBuffer: 16 * 1024 * 1024,
        });
        fs.writeFileSync(dst, compressed);
      }
    },
    resolveId(source, importer) {
      if (!importer || !importer.replace(/\\/g, "/").includes(OFFICEKIT_DIR)) {
        return null;
      }
      if (EMPTY_DYNAMIC_RE.test(source)) {
        return STUB_EMPTY;
      }
      return null;
    },
    load(id) {
      if (id === STUB_FONTS) {
        return [
          "export function officeFontFallback() { return undefined; }",
          "export async function loadOfficeFonts() { return undefined; }",
        ].join("\n");
      }
      if (id === STUB_EMPTY) {
        return [
          "export const faces = [];",
          "export async function loadOfficeArt() { return { normalizeRaster: () => null, renderPicture: () => null, renderShape: () => null }; }",
          "export async function loadOfficeCharts() { return null; }",
          "export default null;",
        ].join("\n");
      }
      return null;
    },
    transform(code, id) {
      const normalized = id.replace(/\\/g, "/");
      if (!normalized.includes(OFFICEKIT_DIR)) {
        return null;
      }
      let next = code;
      // Use macOS system fonts directly instead of bundling ~2.6 MB LZMA of embedded WOFF2 chunks.
      if (/chunk-[A-Z0-9]+\.js$/i.test(normalized) && next.includes("loadOfficeFonts") && next.includes("officeFontFallback") && next.includes("@extend-ai/office-fonts")) {
        return [
          "export function officeFontFallback() { return undefined; }",
          "export async function loadOfficeFonts() { return undefined; }",
        ].join("\n");
      }
      // OfficeKitXlsxViewer runs with useWorker={false} in WKWebView, so drop the worker URL asset.
      if (next.includes("./xlsx-worker.js")) {
        next = next.replace(
          /new Worker\(new URL\("\.\/xlsx-worker\.js",\s*import\.meta\.url\),\s*\{[^}]*\}\)/g,
          "null"
        );
      }
      // Drop unused experimental full chart WASM URL reference.
      if (next.includes("./office_charts_full_bg.wasm")) {
        next = next.replace(
          /new URL\("\.\/office_charts_full_bg\.wasm",\s*import\.meta\.url\)/g,
          "undefined"
        );
      }
      return next === code ? null : { code: next, map: null };
    },
    generateBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (
          /\.map$/i.test(fileName) ||
          /office_charts(?:_full)?_bg.*\.wasm$/i.test(fileName) ||
          /duke_sheets_wasm_bg.*\.wasm$/i.test(fileName) ||
          /xlsx-worker.*\.js$/i.test(fileName)
        ) {
          delete bundle[fileName];
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [katexWoff2OnlyPlugin(), officeKitSlimPlugin(), react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  build: {
    target: "safari16",
    outDir: "dist",
    minify: "esbuild",
    sourcemap: false,
    cssMinify: true,
  },
});
