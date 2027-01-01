import { invoke } from "@tauri-apps/api/core";

const RECENT_FILES_KEY = "folio.recentFiles";
const THEME_STORAGE_KEY = "folio.themeSettings.v1";
const WORKSPACE_GROUPS_KEY = "folio.workspace.groups.v1";

export async function isCaptureMode(): Promise<boolean> {
  try {
    return await invoke<boolean>("is_capture_mode");
  } catch {
    return false;
  }
}

export async function isCaptureRound3(): Promise<boolean> {
  try {
    return await invoke<boolean>("is_capture_round3");
  } catch {
    return false;
  }
}

export async function isCaptureRound4(): Promise<boolean> {
  try {
    return await invoke<boolean>("is_capture_round4");
  } catch {
    return false;
  }
}

export async function seedCaptureLocalStorage(): Promise<void> {
  const home = await invoke<string>("capture_home_dir");
  const samplesDir = `${home}/Documents/Documents - M5/folio-samples`;
  const recents = [
    `${samplesDir}/arxiv-1706.03762.pdf`,
    `${samplesDir}/calibre-demo.docx`,
    `${samplesDir}/calamine-multisheet.xlsx`,
    `${samplesDir}/folio-markdown-showcase.md`,
  ];
  localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(recents));
  if (await isCaptureRound4()) {
    localStorage.setItem(
      WORKSPACE_GROUPS_KEY,
      JSON.stringify({
        groups: [
          {
            id: "grp-r4-reading",
            name: "Reading List",
            filePaths: [
              `${samplesDir}/arxiv-1706.03762.pdf`,
              `${samplesDir}/folio-markdown-showcase.md`,
            ],
            color: "#3760F9",
            createdAt: Date.now(),
            expanded: true,
          },
        ],
        pinnedPaths: [
          `${samplesDir}/arxiv-1706.03762.pdf`,
          `${samplesDir}/folio-markdown-showcase.md`,
        ],
        tagsByPath: {},
      })
    );
  }
  localStorage.setItem(
    THEME_STORAGE_KEY,
    JSON.stringify({
      themeMode: "light",
      presetId: "warm-editorial",
      fontSizePx: 15,
      lineHeight: 1.62,
      measureCh: 68,
      accentColor: "#3760f9",
      tableDensity: "comfortable",
      customCss: "",
    })
  );
}

const log = (message: string) => {
  console.log(`[capture] ${message}`);
  void invoke("capture_log", { message }).catch(() => {});
};

// Use Rust-side sleep to avoid macOS WKWebView background/occlusion timer throttling.
const sleep = (ms: number) => invoke<void>("capture_sleep", { ms });

async function waitFrames(_count = 4): Promise<void> {
  // WKSnapshotConfiguration sets afterScreenUpdates=true, so one short pause suffices.
  await sleep(180);
}

async function waitFontsReady(): Promise<void> {
  if (document.fonts.status === "loaded") return;
  try {
    await Promise.race([document.fonts.ready, sleep(500)]);
  } catch {
    // Ignore font readiness errors.
  }
}

async function waitFor(
  label: string,
  predicate: () => boolean,
  timeoutMs = 15_000,
  intervalMs = 500
): Promise<void> {
  const start = Date.now();
  let tries = 0;
  while (Date.now() - start < timeoutMs) {
    tries += 1;
    let ok = false;
    try {
      ok = predicate();
    } catch (err) {
      log(`WARN predicate error (${label}): ${String(err)}`);
    }
    if (ok) {
      log(`OK ${label} (tries=${tries}, ${Date.now() - start}ms)`);
      return;
    }
    await sleep(intervalMs);
  }
  console.warn(`[capture] Timed out waiting for: ${label}`);
  log(`WARN timeout waiting for: ${label} (tries=${tries}, elapsed=${Date.now() - start}ms)`);
}

function getActivePane(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".tab-panel.is-active");
}

function scrollMarkdownToShowcase(pane: HTMLElement | null): void {
  if (!pane) return;
  const headings = Array.from(pane.querySelectorAll<HTMLElement>("h2, h3"));
  const codeHeading = headings.find((h) => (h.textContent ?? "").includes("Code Block"));
  const mermaid = pane.querySelector<HTMLElement>(".mermaid-diagram");
  if (mermaid) {
    // Center viewport so Table, KaTeX, and full Mermaid diagram fit cleanly.
    const bottom = mermaid.offsetTop + mermaid.offsetHeight + 48;
    const viewH = pane.clientHeight || 848;
    pane.scrollTop = Math.max(0, bottom - viewH);
  } else if (codeHeading) {
    pane.scrollTop = Math.max(0, codeHeading.offsetTop - 24);
  }
}

function ensureSolidChrome(): void {
  // Disable native OS vibrancy transparency during WKWebView snapshotting so sidebars render solid.
  document.documentElement.classList.remove("vibrant");
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  proto?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function setTextareaValue(textarea: HTMLTextAreaElement, value: string): void {
  const proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  proto?.set?.call(textarea, value);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  textarea.dispatchEvent(new Event("change", { bubbles: true }));
}

function installSafePointerCapture(): void {
  const orig = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = function (pointerId: number) {
    try {
      orig.call(this, pointerId);
    } catch {
      // Synthetic PointerEvents in capture mode have no active hardware pointer.
    }
  };
}

function clickTabByTitle(substring: string): boolean {
  const tabs = Array.from(document.querySelectorAll<HTMLElement>('.tab-strip [role="tab"]'));
  const target = tabs.find((t) => (t.textContent ?? "").includes(substring));
  if (target) {
    target.click();
    return true;
  }
  return false;
}

function closeTabByTitle(substring: string): boolean {
  const tabs = Array.from(document.querySelectorAll<HTMLElement>('.tab-strip [role="tab"]'));
  const target = tabs.find((t) => (t.textContent ?? "").includes(substring));
  const closeBtn = target?.querySelector<HTMLButtonElement>(".doc-tab-close");
  if (closeBtn) {
    closeBtn.click();
    return true;
  }
  return false;
}

async function openSample(path: string, expectTitle: string): Promise<void> {
  await invoke("capture_open_file", { path });
  await waitFor(
    `tab ${expectTitle} loaded`,
    () => {
      const titleEl = document.querySelector(".toolbar-title");
      const activePane = getActivePane();
      const loading = activePane?.querySelector(".doc-loading-card, .spinner-ring");
      return Boolean(titleEl?.textContent?.includes(expectTitle)) && !loading;
    },
    25_000
  );
  await waitFrames(4);
}

async function waitImagesLoaded(scope: ParentNode): Promise<void> {
  const imgs = Array.from(scope.querySelectorAll<HTMLImageElement>("img"));
  if (imgs.length === 0) return;
  await waitFor(
    "images loaded",
    () => imgs.every((img) => img.complete),
    2_000
  );
  const pending = imgs.filter((img) => !img.complete);
  if (pending.length > 0) {
    await log(`pending imgs (${pending.length}): ${pending.map((i) => i.src.slice(0, 60)).join(", ")}`);
  }
}

async function setThemeMode(mode: "light" | "dark"): Promise<void> {
  if (document.documentElement.dataset.themeMode === mode) return;
  const settingsBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Settings"]');
  const wasOpen = Boolean(document.querySelector(".side-drawer.is-open"));
  if (!wasOpen) {
    settingsBtn?.click();
    await waitFor("settings drawer open", () => Boolean(document.querySelector(".side-drawer.is-open")), 5_000);
    await sleep(350);
  }
  const label = mode === "light" ? "Light" : "Dark";
  const radio = Array.from(document.querySelectorAll<HTMLButtonElement>('.side-drawer.is-open [role="radio"]')).find(
    (b) => b.textContent?.trim() === label
  );
  radio?.click();
  await waitFor(
    `theme mode ${mode}`,
    () => document.documentElement.dataset.themeMode === mode,
    5_000
  );
  if (!wasOpen) {
    document.querySelector<HTMLButtonElement>('button[aria-label="Close settings"]')?.click();
    await waitFor("settings drawer closed", () => !document.querySelector(".side-drawer.is-open"), 5_000);
    await sleep(350);
  }
  await waitFrames(6);
  await sleep(250);
}

function flushAnimations(): void {
  void document.body.offsetHeight;
  for (const anim of document.getAnimations()) {
    try {
      anim.finish();
    } catch {
      // Ignore non-finite or cancelled animations.
    }
  }
}

async function snapTo(relPath: string): Promise<void> {
  ensureSolidChrome();
  await waitFontsReady();
  await waitFrames(4);
  flushAnimations();
  await sleep(60);
  log(`snapping ${relPath}...`);
  const result = await invoke<string>("capture_window_snapshot", { outputPath: relPath });
  log(`saved ${result}`);
}

async function snap(filename: string): Promise<void> {
  await snapTo(`docs/screenshots/raw/${filename}`);
}

function installCaptureRafPump(): void {
  // WKWebView throttles requestAnimationFrame in occluded/unfocused windows,
  // stalling pdf.js page.render() and theme-switching cleanup.
  let nextId = 1;
  let pending = new Map<number, FrameRequestCallback>();
  let pumping = false;

  const schedulePump = () => {
    if (pumping) return;
    pumping = true;
    void sleep(16).then(() => {
      pumping = false;
      const batch = Array.from(pending.values());
      pending.clear();
      const now = performance.now();
      for (const cb of batch) {
        try {
          cb(now);
        } catch (err) {
          console.error("[capture-raf] callback error:", err);
        }
      }
      if (pending.size > 0) schedulePump();
    });
  };

  window.requestAnimationFrame = (cb: FrameRequestCallback): number => {
    const id = nextId++;
    pending.set(id, cb);
    schedulePump();
    return id;
  };
  window.cancelAnimationFrame = (id: number): void => {
    pending.delete(id);
  };
}

async function runRound3CaptureShots(): Promise<void> {
  const outDir = "docs/screenshots/round3";
  const framesDir = `${outDir}/gif-frames`;
  installSafePointerCapture();

  await log("Starting Round 3 verification capture...");
  await invoke("resize_capture_window", { width: 1440, height: 900 });
  ensureSolidChrome();
  await waitFontsReady();
  await sleep(400);
  await setThemeMode("light");

  const home = await invoke<string>("capture_home_dir");
  const samplesDir = `${home}/Documents/Documents - M5/folio-samples`;

  // Open 4 real sample docs (read-only; never modify sample files)
  await openSample(`${samplesDir}/folio-markdown-showcase.md`, "folio-markdown-showcase.md");
  await waitFor(
    "markdown mermaid + katex rendered",
    () => {
      const pane = getActivePane();
      return Boolean(pane?.querySelector(".mermaid-diagram svg") && pane?.querySelector(".katex"));
    },
    20_000
  );

  await openSample(`${samplesDir}/calibre-demo.docx`, "calibre-demo.docx");
  await waitFor(
    "docx rendered",
    () => Boolean(getActivePane()?.querySelector(".docx-page")),
    15_000
  );

  await openSample(`${samplesDir}/arxiv-1706.03762.pdf`, "arxiv-1706.03762.pdf");
  await waitFor(
    "pdf canvas rendered",
    () => {
      const pane = getActivePane();
      if (!pane) return false;
      const canvases = Array.from(pane.querySelectorAll<HTMLCanvasElement>("canvas"));
      const rendered = pane.querySelector(".pdf-page-container")?.getAttribute("data-rendered-page");
      return Boolean(rendered) && canvases.some((c) => c.width > 300 && c.height > 300);
    },
    20_000,
    400
  );

  await openSample(`${samplesDir}/seaborn-penguins.csv`, "seaborn-penguins.csv");
  await waitFor(
    "csv grid rendered",
    () => Boolean(getActivePane()?.querySelector(".tabular-viewport .tabular-header-cell")),
    15_000
  );

  // r3-01: Sorted + filtered grid on seaborn-penguins.csv
  {
    const pane = getActivePane();
    const initialCountText = pane?.querySelector(".tabular-count-pill")?.textContent ?? "";
    const headers = Array.from(pane?.querySelectorAll<HTMLElement>(".tabular-header-cell") ?? []);
    const sortTarget = headers[2] ?? headers[0];
    sortTarget?.click();
    await sleep(200);
    const filterInput = pane?.querySelector<HTMLInputElement>(
      'input.tabular-filter-input[aria-label="Quick filter rows across all columns"]'
    );
    if (filterInput) {
      setInputValue(filterInput, "Adelie");
    }
    await waitFor(
      "csv filtered rows updated",
      () => {
        const text = getActivePane()?.querySelector(".tabular-count-pill")?.textContent ?? "";
        return text.includes("Showing ") && text !== initialCountText;
      },
      10_000,
      200
    );
    await sleep(250);
    await snapTo(`${outDir}/r3-01-sorted-filtered-grid.png`);

    // Clear filter and sort
    const clearBtn = Array.from(getActivePane()?.querySelectorAll<HTMLButtonElement>(".tabular-filter-bar button") ?? [])
      .find((b) => b.textContent?.trim() === "Clear");
    if (clearBtn) {
      clearBtn.click();
    } else if (filterInput) {
      setInputValue(filterInput, "");
    }
    await sleep(150);
  }

  // r3-02: Narrow 760x680 layout on folio-markdown-showcase.md
  clickTabByTitle("folio-markdown-showcase.md");
  await waitFor(
    "markdown tab active for narrow shot",
    () => Boolean(document.querySelector(".toolbar-title")?.textContent?.includes("folio-markdown-showcase.md")),
    5_000
  );
  await invoke("resize_capture_window", { width: 760, height: 680 });
  await sleep(350);
  await snapTo(`${outDir}/r3-02-narrow-760px.png`);
  await invoke("resize_capture_window", { width: 1440, height: 900 });
  await sleep(350);

  // r3-03: Workspace Canvas mode with Auto-Arrange + Fit All
  const canvasToggleBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Workspace Canvas"]');
  canvasToggleBtn?.click();
  await waitFor(
    "workspace canvas visible",
    () => Boolean(document.querySelector(".workspace-canvas")),
    5_000
  );
  const autoArrangeBtn = Array.from(document.querySelectorAll<HTMLButtonElement>(".canvas-controls button"))
    .find((b) => b.textContent?.trim() === "Auto-Arrange");
  autoArrangeBtn?.click();
  await sleep(200);
  const fitAllBtn = Array.from(document.querySelectorAll<HTMLButtonElement>(".canvas-controls button"))
    .find((b) => b.textContent?.trim() === "Fit All");
  fitAllBtn?.click();
  await sleep(400);
  await snapTo(`${outDir}/r3-03-workspace-canvas.png`);

  // Canvas Drag-and-Drop GIF frames (frame-00.png through frame-15.png, 16 frames total)
  {
    const viewport = document.querySelector<HTMLElement>(".workspace-canvas");
    const cards = Array.from(document.querySelectorAll<HTMLElement>(".canvas-card"));
    if (viewport && cards.length >= 2) {
      const card0 = cards[0];
      const card1 = cards[1];
      const header0 = card0.querySelector<HTMLElement>(".canvas-card-header") ?? card0;
      const r0 = header0.getBoundingClientRect();
      const r1 = card1.getBoundingClientRect();

      const startX = r0.left + r0.width * 0.5;
      const startY = r0.top + r0.height * 0.5;
      const endX = r1.left + r1.width * 0.35;
      const endY = r1.top + r1.height * 0.35;

      const makePointerEvent = (type: string, x: number, y: number, buttons: number) =>
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          pointerId: 1,
          pointerType: "mouse",
          isPrimary: true,
          button: 0,
          buttons,
          clientX: x,
          clientY: y,
        });

      const pad = (n: number) => String(n).padStart(2, "0");

      // frame-00: initial resting state before drag
      await snapTo(`${framesDir}/frame-${pad(0)}.png`);

      // Start drag via real pointerdown on first card header
      header0.dispatchEvent(makePointerEvent("pointerdown", startX, startY, 1));
      await sleep(40);

      // frame-01..frame-12: 12 smooth intermediate pointermove steps
      const moveSteps = 12;
      for (let i = 1; i <= moveSteps; i++) {
        const t = i / moveSteps;
        // Smoothstep easing for natural drag motion
        const eased = t * t * (3 - 2 * t);
        const x = startX + (endX - startX) * eased;
        const y = startY + (endY - startY) * eased;
        viewport.dispatchEvent(makePointerEvent("pointermove", x, y, 1));
        await sleep(40);
        await snapTo(`${framesDir}/frame-${pad(i)}.png`);
      }

      // frame-13: release pointer so 24px snap + collision avoidance runs
      viewport.dispatchEvent(makePointerEvent("pointerup", endX, endY, 0));
      await sleep(60);
      await snapTo(`${framesDir}/frame-${pad(13)}.png`);

      // frame-14..frame-15: 2 settle frames
      await sleep(140);
      await snapTo(`${framesDir}/frame-${pad(14)}.png`);
      await sleep(140);
      await snapTo(`${framesDir}/frame-${pad(15)}.png`);
    } else {
      log(`WARN skipped GIF frames (canvas cards found: ${cards.length})`);
    }
  }

  // Exit Workspace Canvas mode
  const doneCanvasBtn = Array.from(document.querySelectorAll<HTMLButtonElement>(".canvas-controls button"))
    .find((b) => b.textContent?.trim() === "Done");
  if (doneCanvasBtn) {
    doneCanvasBtn.click();
  } else {
    canvasToggleBtn?.click();
  }
  await waitFor("workspace canvas closed", () => !document.querySelector(".workspace-canvas"), 5_000);
  await sleep(250);

  // r3-04: Tools Drawer open
  document.querySelector<HTMLButtonElement>('button[aria-label="Document Tools"]')?.click();
  await waitFor(
    "tools drawer open",
    () => Boolean(document.querySelector('.side-drawer.is-open[aria-label="Document Tools"]')),
    5_000
  );
  await sleep(300);
  await snapTo(`${outDir}/r3-04-tools-panel.png`);

  // r3-05: Switch to arxiv-1706.03762.pdf and open Inspect PDF inside Tools Drawer
  clickTabByTitle("arxiv-1706.03762.pdf");
  await waitFor(
    "pdf tab active for inspection",
    () => Boolean(document.querySelector(".toolbar-title")?.textContent?.includes("arxiv-1706.03762.pdf")),
    5_000
  );
  await sleep(250);
  const inspectCard = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.side-drawer.is-open[aria-label="Document Tools"] .tool-card')
  ).find((btn) => (btn.textContent ?? "").includes("Inspect PDF"));
  inspectCard?.click();
  await waitFor(
    "pdf inspection result rendered",
    () => {
      const summary = document.querySelector(".inspection-summary .inspection-badge");
      const hasOutput = Boolean(
        document.querySelector('textarea[aria-label="Extracted Markdown"]') ||
          document.querySelector(".inspection-table")
      );
      return Boolean(summary && hasOutput);
    },
    25_000,
    300
  );
  await sleep(300);
  await snapTo(`${outDir}/r3-05-inspect-pdf.png`);
  document.querySelector<HTMLButtonElement>('button[aria-label="Close document tools"]')?.click();
  await waitFor(
    "tools drawer closed",
    () => !document.querySelector('.side-drawer.is-open[aria-label="Document Tools"]'),
    5_000
  );
  await sleep(250);

  // r3-06: Document Chat drawer (Local Index Only, Open Tabs scope, query + citation chips)
  document.querySelector<HTMLButtonElement>('button[aria-label="Chat with Documents"]')?.click();
  await waitFor(
    "document chat drawer open",
    () => Boolean(document.querySelector(".chat-drawer.is-open")),
    5_000
  );
  const openTabsScopeBtn = Array.from(
    document.querySelectorAll<HTMLButtonElement>('.chat-drawer [aria-label="Document scope"] button')
  ).find((b) => b.textContent?.trim() === "Open Tabs");
  openTabsScopeBtn?.click();
  await waitFor(
    "document chat index ready",
    () => {
      const status = document.querySelector(".chat-drawer .chat-count")?.textContent ?? "";
      return status.includes("doc") && status.includes("chunk") && !status.includes("Indexing");
    },
    20_000,
    300
  );
  const composer = document.querySelector<HTMLTextAreaElement>('.chat-drawer textarea[aria-label="Question"]');
  if (composer) {
    setTextareaValue(composer, "attention transformer");
  }
  await sleep(100);
  const askBtn = document.querySelector<HTMLButtonElement>('.chat-drawer form.chat-compose button[type="submit"]');
  askBtn?.click();
  await waitFor(
    "document chat answer with citation chips",
    () => {
      const turns = document.querySelectorAll(".chat-drawer .chat-turn").length;
      const sources = document.querySelectorAll(".chat-drawer .chat-source").length;
      return turns > 0 && sources > 0;
    },
    10_000,
    200
  );
  await sleep(300);
  await snapTo(`${outDir}/r3-06-document-chat.png`);

  await log("Round 3 capture complete (6 PNGs + 16 GIF frames).");
}

async function openMoreMenuAndClick(labelSubstring: string): Promise<boolean> {
  const moreBtn = document.querySelector<HTMLButtonElement>('button[aria-label="More actions"]');
  if (!moreBtn) return false;
  moreBtn.click();
  await waitFor(
    "more menu open",
    () => Boolean(document.querySelector(".toolbar-more-menu")),
    4_000,
    150
  );
  await sleep(120);
  const items = Array.from(document.querySelectorAll<HTMLButtonElement>('.toolbar-more-menu [role="menuitem"]'));
  const target = items.find((btn) => (btn.textContent ?? "").includes(labelSubstring));
  if (!target) return false;
  target.click();
  return true;
}

async function runRound4CaptureShots(): Promise<void> {
  const outDir = "docs/screenshots/round4";
  installSafePointerCapture();

  await log("Starting Round 4 verification capture...");
  await invoke("resize_capture_window", { width: 1440, height: 900 });
  ensureSolidChrome();
  await waitFontsReady();
  await sleep(450);
  await setThemeMode("light");

  const home = await invoke<string>("capture_home_dir");
  const samplesDir = `${home}/Documents/Documents - M5/folio-samples`;

  // r4-01: Welcome screen showing Lime Mascot logo, FolderFloat hero, calm toolbar, sidebar
  await waitFor(
    "welcome shell ready",
    () =>
      Boolean(document.querySelector(".welcome-state")) &&
      Boolean(document.querySelector(".fm-folder-float")),
    10_000
  );
  await sleep(450);
  await snapTo(`${outDir}/r4-01-welcome-shell.png`);

  // r4-02: JSON Viewer (read-only package.json)
  await openSample(`${home}/Projects/folio/package.json`, "package.json");
  await waitFor(
    "json viewer rendered",
    () => Boolean(getActivePane()?.querySelector(".json-viewer .json-toolbar")),
    15_000
  );
  await sleep(350);
  await snapTo(`${outDir}/r4-02-json-viewer.png`);

  // r4-03: Markdown showcase at 720x680, 1100x760, and 1440x900 with text selection bar
  await openSample(`${samplesDir}/folio-markdown-showcase.md`, "folio-markdown-showcase.md");
  await waitFor(
    "markdown showcase rendered",
    () => {
      const pane = getActivePane();
      return Boolean(pane?.querySelector(".doc-prose p"));
    },
    20_000
  );
  await invoke("resize_capture_window", { width: 720, height: 680 });
  await sleep(380);
  await snapTo(`${outDir}/r4-03-selection-and-toolbar-720px.png`);

  await invoke("resize_capture_window", { width: 1100, height: 760 });
  await sleep(380);
  await snapTo(`${outDir}/r4-03b-toolbar-1100px.png`);

  await invoke("resize_capture_window", { width: 1440, height: 900 });
  await sleep(380);
  {
    const pane = getActivePane();
    if (pane) pane.scrollTop = 0;
    const para = pane?.querySelector<HTMLElement>(".doc-prose p");
    if (para) {
      para.scrollIntoView({ block: "center" });
      await sleep(160);
      const range = document.createRange();
      range.selectNodeContents(para);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
      para.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
    }
    await waitFor(
      "selection action bar visible",
      () => Boolean(document.querySelector(".selection-action-bar")),
      6_000,
      150
    );
    await sleep(250);
    await snapTo(`${outDir}/r4-03c-selection-bar.png`);
    window.getSelection()?.removeAllRanges();
    document.dispatchEvent(new Event("selectionchange"));
    await sleep(150);
  }

  // r4-04: PDF E-Sign modal with Stepper on arxiv-1706.03762.pdf
  await openSample(`${samplesDir}/arxiv-1706.03762.pdf`, "arxiv-1706.03762.pdf");
  await waitFor(
    "pdf rendered for esign",
    () => {
      const pane = getActivePane();
      const rendered = pane?.querySelector(".pdf-page-container")?.getAttribute("data-rendered-page");
      return Boolean(rendered);
    },
    20_000,
    400
  );
  const fillSignBtn = Array.from(getActivePane()?.querySelectorAll<HTMLButtonElement>("button") ?? [])
    .find((b) => (b.title ?? "").includes("Fill & Sign PDF") || (b.textContent ?? "").includes("Fill & Sign"));
  if (fillSignBtn) {
    fillSignBtn.click();
  } else {
    await openMoreMenuAndClick("E-Sign PDF");
  }
  await waitFor(
    "esign modal + stepper rendered",
    () =>
      Boolean(document.querySelector(".esign-modal .fm-stepper")) &&
      Boolean(document.querySelector<HTMLCanvasElement>(".esign-preview-canvas")?.width),
    15_000,
    300
  );
  await sleep(350);
  await snapTo(`${outDir}/r4-04-esign-stepper.png`);
  document.querySelector<HTMLButtonElement>('button[aria-label="Close E-Sign modal"]')?.click();
  await waitFor("esign modal closed", () => !document.querySelector(".esign-modal"), 5_000);
  await sleep(200);

  // r4-05: Connect to AI MCP modal with Stepper + 9 clients
  await openMoreMenuAndClick("Connect to AI");
  await waitFor(
    "connect ai modal + stepper + clients rendered",
    () =>
      Boolean(document.querySelector(".mcp-modal .fm-stepper")) &&
      document.querySelectorAll(".mcp-modal .mcp-client-card").length >= 8,
    10_000,
    250
  );
  await sleep(350);
  await snapTo(`${outDir}/r4-05-connect-ai-mcp.png`);
  document.querySelector<HTMLButtonElement>('button[aria-label="Close Connect to AI"]')?.click();
  await waitFor("connect ai modal closed", () => !document.querySelector(".mcp-modal"), 5_000);
  await sleep(200);

  // r4-06: AboutModal with Lime Mascot logo, v0.3.0, MIT OR Apache-2.0, tabs
  await openMoreMenuAndClick("About Folio");
  await waitFor(
    "about modal rendered",
    () => Boolean(document.querySelector(".about-modal")),
    5_000,
    150
  );
  await sleep(300);
  await snapTo(`${outDir}/r4-06-about-legal.png`);

  await log("Round 4 capture complete (8 PNGs).");
}

export async function runCaptureShots(): Promise<void> {
  let exitCode = 0;
  installCaptureRafPump();
  window.addEventListener("error", (ev) => {
    void invoke("capture_log", { message: `WINDOW ERROR: ${ev.message}` }).catch(() => {});
  });
  window.addEventListener("unhandledrejection", (ev) => {
    void invoke("capture_log", { message: `UNHANDLED REJECTION: ${String(ev.reason)}` }).catch(() => {});
  });
  try {
    if (await isCaptureRound4()) {
      await runRound4CaptureShots();
      return;
    }
    if (await isCaptureRound3()) {
      await runRound3CaptureShots();
      return;
    }
    await log("Starting App Store screenshot capture...");
    await invoke("resize_capture_window", { width: 1440, height: 900 });
    await log("Window resized to 1440x900");
    ensureSolidChrome();
    await waitFontsReady();
    await sleep(600);
    await log("Fonts ready, checking welcome screen...");

    const home = await invoke<string>("capture_home_dir");
    await log(`home=${home}`);
    const samplesDir = `${home}/Documents/Documents - M5/folio-samples`;

    // Ensure Welcome screen shows samples and recents in light mode.
    await log(`current themeMode=${document.documentElement.dataset.themeMode ?? "unset"}`);
    await setThemeMode("light");
    await log("waiting for welcome samples...");
    await waitFor(
      "welcome samples loaded",
      () => document.querySelectorAll(".welcome-state .recent-item, .welcome-lower-grid button").length > 3,
      10_000
    );
    await log("welcome samples ready, sleeping 300ms...");
    await sleep(300);

    // 01: Welcome screen
    await snap("01-welcome.png");

    // 02: Markdown showcase (TOC, code, KaTeX, Mermaid)
    await openSample(`${samplesDir}/folio-markdown-showcase.md`, "folio-markdown-showcase.md");
    await waitFor(
      "markdown mermaid + katex + code",
      () => {
        const pane = getActivePane();
        if (!pane) return false;
        const hasMermaid = Boolean(pane.querySelector(".mermaid-diagram svg"));
        const hasKatex = Boolean(pane.querySelector(".katex"));
        const hasHljs = Boolean(pane.querySelector("code.hljs"));
        return hasMermaid && hasKatex && hasHljs;
      },
      25_000
    );
    {
      const pane = getActivePane();
      if (pane) await waitImagesLoaded(pane);
      scrollMarkdownToShowcase(pane);
    }
    await sleep(400);
    await snap("02-markdown.png");

    // 03: DOCX with Outline sidebar
    await openSample(`${samplesDir}/calibre-demo.docx`, "calibre-demo.docx");
    await waitFor(
      "docx rendered",
      () => Boolean(getActivePane()?.querySelector(".docx-page")),
      15_000
    );
    await sleep(600);
    await snap("03-docx.png");

    // 04: PDF with Pages sidebar
    await openSample(`${samplesDir}/arxiv-1706.03762.pdf`, "arxiv-1706.03762.pdf");
    await sleep(1200);
    await waitFor(
      "pdf canvas rendered",
      () => {
        const pane = getActivePane();
        if (!pane) return false;
        const err = pane.querySelector(".viewer-inline-error");
        if (err) {
          log(`PDF ERROR: ${err.textContent ?? ""}`);
          return true;
        }
        const canvases = Array.from(pane.querySelectorAll<HTMLCanvasElement>("canvas"));
        const rendered = pane.querySelector(".pdf-page-container")?.getAttribute("data-rendered-page");
        return Boolean(rendered) && canvases.some((c) => c.width > 300 && c.height > 300);
      },
      20_000,
      500
    );
    await sleep(500);
    await snap("04-pdf.png");

    // 05: XLSX multisheet with Sheets sidebar
    await openSample(`${samplesDir}/calamine-multisheet.xlsx`, "calamine-multisheet.xlsx");
    await waitFor(
      "xlsx grid rendered",
      () => {
        const pane = getActivePane();
        return Boolean(pane?.querySelector(".tabular-viewport table, .tabular-viewport tr, .tabular-viewport"));
      },
      20_000
    );
    await sleep(450);
    await snap("05-xlsx.png");

    // 06: CSV
    await openSample(`${samplesDir}/seaborn-penguins.csv`, "seaborn-penguins.csv");
    await waitFor(
      "csv grid rendered",
      () => {
        const pane = getActivePane();
        return Boolean(pane?.querySelector(".tabular-viewport"));
      },
      20_000
    );
    await sleep(400);
    await snap("06-csv.png");

    // 07: PPTX with Slides sidebar
    await openSample(`${samplesDir}/poi-sample-show.pptx`, "poi-sample-show.pptx");
    await waitFor(
      "pptx rendered",
      () => Boolean(getActivePane()?.querySelector(".pptx-shell")),
      20_000
    );
    await sleep(500);
    await snap("07-pptx.png");

    // 08: Image with Inspector sidebar
    await openSample(`${samplesDir}/folio-social-preview.png`, "folio-social-preview.png");
    await waitFor(
      "image rendered",
      () => {
        const img = getActivePane()?.querySelector<HTMLImageElement>(".image-shell img");
        return Boolean(img && img.complete && img.naturalWidth > 0);
      },
      20_000
    );
    await sleep(350);
    await snap("08-image.png");

    // 09: Edit mode (Rich WYSIWYG) on folio-markdown-showcase.md (do NOT save or modify)
    clickTabByTitle("folio-markdown-showcase.md");
    await waitFor(
      "markdown tab active",
      () => Boolean(document.querySelector(".toolbar-title")?.textContent?.includes("folio-markdown-showcase.md")),
      5_000
    );
    const mdPane = getActivePane();
    if (mdPane) mdPane.scrollTop = 0;
    const editBtn = document.querySelector<HTMLButtonElement>('button[title*="Edit Document"]');
    editBtn?.click();
    await waitFor(
      "markdown rich editor active",
      () => Boolean(getActivePane()?.querySelector(".tiptap-shell .ProseMirror")),
      10_000
    );
    await waitFor(
      "markdown rich editor table rendered",
      () => Boolean(getActivePane()?.querySelector(".ProseMirror table")),
      5_000
    );
    await sleep(500);
    await snap("09-edit-mode.png");
    // Exit Edit mode cleanly (never modified, so not dirty)
    document.querySelector<HTMLButtonElement>('button[title="Done (Cmd+E)"]')?.click();
    await waitFor(
      "markdown read mode restored",
      () => !getActivePane()?.querySelector(".md-editor-shell"),
      5_000
    );

    // 10: Find bar on calibre-demo.docx searching "calibre"
    clickTabByTitle("calibre-demo.docx");
    await waitFor(
      "docx tab active",
      () => Boolean(document.querySelector(".toolbar-title")?.textContent?.includes("calibre-demo.docx")),
      5_000
    );
    document.querySelector<HTMLButtonElement>('button[aria-label="Find in document"]')?.click();
    await waitFor(
      "find input visible",
      () => Boolean(document.querySelector<HTMLInputElement>("input.mac-search")),
      5_000
    );
    const searchInput = document.querySelector<HTMLInputElement>("input.mac-search");
    if (searchInput) {
      setInputValue(searchInput, "calibre");
      searchInput.focus();
    }
    await waitFor(
      "find matches highlighted",
      () => {
        const pill = document.querySelector(".match-pill")?.textContent ?? "";
        const marks = getActivePane()?.querySelectorAll("mark.folio-find").length ?? 0;
        return pill.includes("/") && marks > 0;
      },
      10_000
    );
    await sleep(350);
    await snap("10-find.png");

    // Dismiss find bar
    document.querySelector<HTMLButtonElement>('button[aria-label="Close Find"]')?.click();
    await waitFor("find closed", () => !document.querySelector("input.mac-search"), 5_000);

    // 11: True Dark Mode on folio-markdown-showcase.md (reopen so Mermaid renders in dark theme)
    clickTabByTitle("folio-markdown-showcase.md");
    await waitFor(
      "markdown tab active for dark mode",
      () => Boolean(document.querySelector(".toolbar-title")?.textContent?.includes("folio-markdown-showcase.md")),
      5_000
    );
    await setThemeMode("dark");
    closeTabByTitle("folio-markdown-showcase.md");
    await sleep(200);
    await openSample(`${samplesDir}/folio-markdown-showcase.md`, "folio-markdown-showcase.md");
    await waitFor(
      "dark markdown mermaid + katex",
      () => {
        const pane = getActivePane();
        return Boolean(pane?.querySelector(".mermaid-diagram svg") && pane?.querySelector(".katex"));
      },
      15_000
    );
    scrollMarkdownToShowcase(getActivePane());
    await sleep(450);
    await snap("11-dark-mode.png");

    // Back to Light Mode for 12 & 13
    await setThemeMode("light");

    // 12: Multi-tab bar with exactly 5 open documents across MD, PDF, DOCX, XLSX, PPTX
    closeTabByTitle("seaborn-penguins.csv");
    await sleep(150);
    closeTabByTitle("folio-social-preview.png");
    await sleep(150);
    await waitFor(
      "5 tabs remaining",
      () => document.querySelectorAll('.tab-strip [role="tab"]').length === 5,
      5_000
    );
    clickTabByTitle("arxiv-1706.03762.pdf");
    await waitFor(
      "pdf active in multi-tab",
      () => {
        const titleOk = Boolean(document.querySelector(".toolbar-title")?.textContent?.includes("arxiv-1706.03762.pdf"));
        const activePane = getActivePane();
        const rendered = activePane?.querySelector(".pdf-page-container")?.getAttribute("data-rendered-page");
        const canvases = Array.from(activePane?.querySelectorAll<HTMLCanvasElement>("canvas") ?? []);
        return titleOk && Boolean(rendered) && canvases.some((c) => c.width > 300 && c.height > 300);
      },
      10_000
    );
    await sleep(400);
    await snap("12-multi-tab.png");

    // 13: Settings & Themes drawer open over a document
    clickTabByTitle("folio-markdown-showcase.md");
    await waitFor(
      "markdown active for settings",
      () => Boolean(document.querySelector(".toolbar-title")?.textContent?.includes("folio-markdown-showcase.md")),
      5_000
    );
    scrollMarkdownToShowcase(getActivePane());
    document.querySelector<HTMLButtonElement>('button[aria-label="Settings"]')?.click();
    await waitFor("settings drawer visible", () => Boolean(document.querySelector(".side-drawer.is-open")), 5_000);
    await sleep(350);
    await snap("13-settings.png");
    document.querySelector<HTMLButtonElement>('button[aria-label="Close settings"]')?.click();
    await waitFor("settings drawer closed", () => !document.querySelector(".side-drawer.is-open"), 5_000);
    await sleep(350);

    // 14: Rich WYSIWYG edit mode on CODEX_TOOLS.md (read-only capture, never save/modify!)
    const codexPath = `${home}/Documents/Documents - M5/CODEX_TOOLS.md`;
    await openSample(codexPath, "CODEX_TOOLS.md");
    await waitFor(
      "codex outline preserves inline code",
      () => {
        const items = Array.from(document.querySelectorAll(".sidebar-outline-item"));
        return items.some((el) =>
          (el.textContent ?? "").includes("Connected MCP Servers (~/.codex/config.toml)")
        );
      },
      10_000
    );
    const codexEditBtn = document.querySelector<HTMLButtonElement>('button[title*="Edit Document"]');
    codexEditBtn?.click();
    await waitFor(
      "codex rich editor active with real table",
      () => {
        const pane = getActivePane();
        const tableRows = pane?.querySelectorAll(".ProseMirror table tr").length ?? 0;
        const hasHeadingCode = Array.from(pane?.querySelectorAll(".ProseMirror h2") ?? []).some(
          (h) => (h.textContent ?? "").includes("~/.codex/config.toml")
        );
        return tableRows >= 4 && hasHeadingCode;
      },
      10_000
    );
    await sleep(450);
    await snap("14-edit-codex-tools.png");
    document.querySelector<HTMLButtonElement>('button[title="Done (Cmd+E)"]')?.click();
    await waitFor(
      "codex read mode restored",
      () => !getActivePane()?.querySelector(".md-editor-shell"),
      5_000
    );

    // 15: Split View with CODEX_TOOLS.md and folio-markdown-showcase.md open
    const splitBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Toggle Split View"]');
    splitBtn?.click();
    await waitFor(
      "split view active",
      () => Boolean(document.querySelector(".tab-panels.is-split, .tab-panel.is-split-secondary")),
      5_000
    );
    await sleep(350);
    await snap("15-split-view.png");
    splitBtn?.click();
    await waitFor(
      "split view closed",
      () => !document.querySelector(".tab-panels.is-split"),
      5_000
    );
    await sleep(350);

    // 16: Command Palette
    const paletteBtn = document.querySelector<HTMLButtonElement>('button[aria-label="Command Palette"]');
    if (paletteBtn) {
      paletteBtn.click();
    } else {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true, cancelable: true }));
    }
    await waitFor(
      "command palette visible",
      () => Boolean(document.querySelector(".palette-card.is-open")),
      5_000
    );
    await sleep(300);
    await snap("16-command-palette.png");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await waitFor(
      "command palette closed",
      () => !document.querySelector(".palette-card.is-open"),
      5_000
    );

    await log("All 16 screenshots captured successfully.");
  } catch (err) {
    exitCode = 1;
    await log(`FATAL error: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
    console.error("[capture] Fatal error:", err);
  } finally {
    await sleep(200);
    await invoke("exit_capture_app", { code: exitCode });
  }
}
