#!/usr/bin/env node
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const RAW_DIR = path.join(REPO_ROOT, "docs", "screenshots", "raw");
const OUT_2X_DIR = path.join(REPO_ROOT, "docs", "screenshots", "marketing");
const OUT_1X_DIR = path.join(REPO_ROOT, "docs", "screenshots", "marketing-1440");

const BRAND = {
  gray: { bg: "#F1F2F6", fg: "#17161B", muted: "#52515E", border: "rgba(23, 22, 27, 0.12)", shadow: "0 2px 6px rgba(23, 22, 27, 0.08), 0 18px 44px rgba(23, 22, 27, 0.14), 0 40px 80px rgba(23, 22, 27, 0.08)" },
  cobalt: { bg: "#3760F9", fg: "#FFFFFF", muted: "rgba(255, 255, 255, 0.86)", border: "rgba(255, 255, 255, 0.22)", shadow: "0 2px 6px rgba(10, 20, 60, 0.18), 0 20px 48px rgba(10, 20, 60, 0.26), 0 44px 90px rgba(10, 20, 60, 0.18)" },
  ink: { bg: "#17161B", fg: "#FFFFFF", muted: "rgba(244, 244, 246, 0.74)", border: "rgba(255, 255, 255, 0.14)", shadow: "0 2px 8px rgba(0, 0, 0, 0.32), 0 22px 52px rgba(0, 0, 0, 0.44), 0 44px 90px rgba(0, 0, 0, 0.36)" },
  lavender: { bg: "#DAD9FB", fg: "#17161B", muted: "#3F3D56", border: "rgba(23, 22, 27, 0.12)", shadow: "0 2px 6px rgba(23, 22, 27, 0.08), 0 18px 44px rgba(23, 22, 27, 0.14), 0 40px 80px rgba(23, 22, 27, 0.08)" },
};

const SHOTS = [
  {
    file: "01-welcome.png",
    theme: "gray",
    headline: "One fast viewer for every document.",
    caption: "Open Markdown, Word, PDF, Excel, CSV, PowerPoint, and images natively on macOS.",
  },
  {
    file: "02-markdown.png",
    theme: "cobalt",
    headline: "Markdown with code, math, and diagrams.",
    caption: "Crisp GFM typography with outline navigation, syntax highlighting, KaTeX, and Mermaid.",
  },
  {
    file: "03-docx.png",
    theme: "ink",
    headline: "Read Word documents cleanly.",
    caption: "Open .docx files in a focused page layout with instant heading outlines.",
  },
  {
    file: "04-pdf.png",
    theme: "lavender",
    headline: "Fast PDF reading with page navigation.",
    caption: "Byte-range streaming renders long research papers and manuals with sharp text.",
  },
  {
    file: "05-xlsx.png",
    theme: "gray",
    headline: "Explore multi-sheet Excel workbooks.",
    caption: "Switch sheets from the sidebar and scroll virtualized grids smoothly.",
  },
  {
    file: "06-csv.png",
    theme: "cobalt",
    headline: "Inspect large CSV datasets effortlessly.",
    caption: "Clean tabular alignment, numeric formatting, and instant keyboard navigation.",
  },
  {
    file: "07-pptx.png",
    theme: "ink",
    headline: "Preview slide decks at full clarity.",
    caption: "Browse PowerPoint presentations with crisp layouts and a quick slide sidebar.",
  },
  {
    file: "08-image.png",
    theme: "lavender",
    headline: "Sharp image viewing with metadata.",
    caption: "Inspect dimensions, format, file size, and zoom levels without leaving Folio.",
  },
  {
    file: "09-edit-mode.png",
    theme: "gray",
    headline: "Edit Markdown with live preview.",
    caption: "Toggle into Edit mode anytime with split or visual editing and atomic saves.",
  },
  {
    file: "10-find.png",
    theme: "cobalt",
    headline: "Find matches across any document.",
    caption: "Highlight results instantly and jump forward or backward with Cmd+G.",
  },
  {
    file: "11-dark-mode.png",
    theme: "ink",
    headline: "Designed for true dark mode.",
    caption: "Deep carbon surfaces and high-contrast typography keep long reads comfortable.",
  },
  {
    file: "12-multi-tab.png",
    theme: "lavender",
    headline: "Keep every file one tab away.",
    caption: "Work across PDFs, docs, sheets, slides, and notes inside one lightweight window.",
  },
  {
    file: "13-settings.png",
    theme: "gray",
    headline: "Tailor themes and reading comfort.",
    caption: "Pick presets, fonts, line height, and table density from the settings drawer.",
  },
];

function findChromeBinary() {
  const cacheDir = path.join(os.homedir(), "Library", "Caches", "ms-playwright");
  if (!fs.existsSync(cacheDir)) {
    throw new Error(`Playwright cache not found at ${cacheDir}`);
  }
  const entries = fs.readdirSync(cacheDir).sort().reverse();
  for (const entry of entries) {
    if (entry.startsWith("chromium_headless_shell-")) {
      const candidate = path.join(
        cacheDir,
        entry,
        "chrome-headless-shell-mac-arm64",
        "chrome-headless-shell"
      );
      if (fs.existsSync(candidate)) return candidate;
      const x64 = path.join(
        cacheDir,
        entry,
        "chrome-headless-shell-mac-x64",
        "chrome-headless-shell"
      );
      if (fs.existsSync(x64)) return x64;
    }
    if (entry.startsWith("chromium-")) {
      const candidate = path.join(
        cacheDir,
        entry,
        "chrome-mac-arm64",
        "Google Chrome for Testing.app",
        "Contents",
        "MacOS",
        "Google Chrome for Testing"
      );
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  throw new Error("Could not find installed Chromium binary in ~/Library/Caches/ms-playwright");
}

function buildHtml(shot, rawImageUrl, fontCssUrl) {
  const palette = BRAND[shot.theme];
  const escapedHeadline = shot.headline.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const escapedCaption = shot.caption.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const fontLink = fontCssUrl ? `<link rel="stylesheet" href="${fontCssUrl}">` : "";

  // Traffic light coordinates mirror the native macOS 52px unified toolbar spacer.
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
${fontLink}
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1440px;
    height: 900px;
    overflow: hidden;
    background: ${palette.bg};
    color: ${palette.fg};
    font-family: "Plus Jakarta Sans", "Geist", -apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
  }
  .canvas {
    width: 1440px;
    height: 900px;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 36px 56px 0 56px;
    background: ${palette.bg};
  }
  .copy {
    text-align: center;
    max-width: 1120px;
    margin-bottom: 24px;
  }
  .headline {
    font-size: 38px;
    font-weight: 700;
    line-height: 1.12;
    letter-spacing: -0.03em;
    color: ${palette.fg};
    margin-bottom: 8px;
  }
  .caption {
    font-size: 16.5px;
    font-weight: 500;
    line-height: 1.4;
    letter-spacing: -0.01em;
    color: ${palette.muted};
  }
  .window-frame {
    position: relative;
    width: 1140px;
    height: 712.5px;
    border-radius: 14px;
    overflow: hidden;
    border: 1px solid ${palette.border};
    box-shadow: ${palette.shadow};
    background: ${shot.theme === "ink" ? "#141318" : "#FFFFFF"};
    flex-shrink: 0;
  }
  .window-frame img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .traffic-lights {
    position: absolute;
    top: 2.22%;
    left: 1.25%;
    display: flex;
    align-items: center;
    gap: 6.3px;
    pointer-events: none;
  }
  .dot {
    width: 9.5px;
    height: 9.5px;
    border-radius: 999px;
    display: inline-block;
    box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.16);
  }
  .dot-close { background: #FF5F57; }
  .dot-min { background: #FEBC2E; }
  .dot-max { background: #28C840; }
</style>
</head>
<body>
  <main class="canvas">
    <header class="copy">
      <h1 class="headline">${escapedHeadline}</h1>
      <p class="caption">${escapedCaption}</p>
    </header>
    <div class="window-frame">
      <img src="${rawImageUrl}" alt="${escapedHeadline}" />
      <div class="traffic-lights" aria-hidden="true">
        <span class="dot dot-close"></span>
        <span class="dot dot-min"></span>
        <span class="dot dot-max"></span>
      </div>
    </div>
  </main>
</body>
</html>`;
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

async function launchBrowser(binaryPath) {
  const proc = spawn(
    binaryPath,
    [
      "--headless",
      "--disable-gpu-sandbox",
      "--no-sandbox",
      "--allow-file-access-from-files",
      "--remote-debugging-port=0",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] }
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = "";
    const timer = setTimeout(() => reject(new Error(`Timed out waiting for DevTools URL. stderr=${stderr}`)), 15_000);
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", (chunk) => {
      stderr += chunk;
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });
    proc.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`Browser exited early with code ${code}. stderr=${stderr}`));
    });
  });

  const browserOrigin = new URL(wsUrl);
  const targetsRes = await fetch(`http://${browserOrigin.host}/json/list`);
  const targets = await targetsRes.json();
  const pageTarget = targets.find((t) => t.type === "page") ?? targets[0];
  if (!pageTarget?.webSocketDebuggerUrl) {
    proc.kill();
    throw new Error("No page target found in headless Chromium");
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", () => resolve(), { once: true });
    ws.addEventListener("error", (err) => reject(err), { once: true });
  });

  return { proc, ws, cdp: new CdpClient(ws) };
}

async function main() {
  for (const shot of SHOTS) {
    if (shot.headline.includes("\u2014") || shot.caption.includes("\u2014")) {
      throw new Error(`Em dash detected in marketing copy for ${shot.file}`);
    }
    const rawPath = path.join(RAW_DIR, shot.file);
    if (!fs.existsSync(rawPath)) {
      throw new Error(`Missing raw screenshot: ${rawPath}`);
    }
  }

  fs.mkdirSync(OUT_2X_DIR, { recursive: true });
  fs.mkdirSync(OUT_1X_DIR, { recursive: true });

  const chromeBin = findChromeBinary();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "folio-marketing-"));
  const fontCssUrl = "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap";

  console.log(`Using headless browser: ${chromeBin}`);
  const { proc, ws, cdp } = await launchBrowser(chromeBin);

  try {
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false,
    });

    for (const shot of SHOTS) {
      const rawPath = path.join(RAW_DIR, shot.file);
      const htmlPath = path.join(tempDir, `${shot.file}.html`);
      const html = buildHtml(shot, pathToFileURL(rawPath).href, fontCssUrl);
      fs.writeFileSync(htmlPath, html, "utf8");

      await cdp.send("Page.navigate", { url: pathToFileURL(htmlPath).href });
      await cdp.send("Runtime.evaluate", {
        expression: `new Promise(async (resolve) => {
          const waitLoad = () => new Promise(r => {
            if (document.readyState === "complete") r();
            else window.addEventListener("load", r, { once: true });
          });
          await Promise.race([waitLoad(), new Promise(r => setTimeout(r, 4000))]);
          try {
            await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 3500))]);
          } catch {}
          const imgs = Array.from(document.querySelectorAll("img"));
          await Promise.all(imgs.map(img => img.complete ? Promise.resolve() : new Promise(r => {
            img.addEventListener("load", r, { once: true });
            img.addEventListener("error", r, { once: true });
          })));
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
        })`,
        awaitPromise: true,
      });

      const { data } = await cdp.send("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
      });

      const out2x = path.join(OUT_2X_DIR, shot.file);
      const out1x = path.join(OUT_1X_DIR, shot.file);
      fs.writeFileSync(out2x, Buffer.from(data, "base64"));

      execFileSync("sips", ["-z", "900", "1440", out2x, "--out", out1x], {
        stdio: "ignore",
      });

      const bytes2x = fs.statSync(out2x).size;
      const bytes1x = fs.statSync(out1x).size;
      console.log(`[marketing] ${shot.file} (${shot.theme}) 2880x1800=${bytes2x}B, 1440x900=${bytes1x}B`);
    }

    const loadedFonts = await cdp.send("Runtime.evaluate", {
      expression: `Array.from(document.fonts).filter(f => f.status === "loaded").map(f => f.family + " " + f.weight)`,
      returnByValue: true,
    });
    console.log("Loaded fonts:", JSON.stringify(loadedFonts.result?.value ?? []));
  } finally {
    ws.close();
    proc.kill();
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
