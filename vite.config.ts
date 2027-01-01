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

export default defineConfig({
  plugins: [katexWoff2OnlyPlugin(), react()],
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
