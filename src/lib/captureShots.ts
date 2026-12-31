import { invoke } from "@tauri-apps/api/core";

const RECENT_FILES_KEY = "folio.recentFiles";
const THEME_STORAGE_KEY = "folio.themeSettings.v1";

export async function isCaptureMode(): Promise<boolean> {
  try {
    return await invoke<boolean>("is_capture_mode");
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

async function snap(filename: string): Promise<void> {
  ensureSolidChrome();
  await waitFontsReady();
  await waitFrames(4);
  flushAnimations();
  await sleep(60);
  const relPath = `docs/screenshots/raw/${filename}`;
  log(`snapping ${filename}...`);
  const result = await invoke<string>("capture_window_snapshot", { outputPath: relPath });
  log(`saved ${result}`);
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
