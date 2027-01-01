export async function copyTextToClipboard(text: string): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // WKWebView may reject Async Clipboard API; fall through to execCommand.
    }
  }
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const sel = window.getSelection();
  const savedRanges: Range[] = [];
  if (sel) {
    for (let i = 0; i < sel.rangeCount; i += 1) {
      savedRanges.push(sel.getRangeAt(i).cloneRange());
    }
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.left = "-9999px";
  ta.style.top = "0";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.focus({ preventScroll: true });
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } finally {
    ta.remove();
    if (sel) {
      sel.removeAllRanges();
      for (const range of savedRanges) {
        sel.addRange(range);
      }
    }
    active?.focus({ preventScroll: true });
  }
  if (!ok) {
    throw new Error("Copy command failed.");
  }
}
