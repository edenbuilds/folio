const INLINE_PROPS = [
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "letter-spacing",
  "color",
  "background-color",
  "margin-top",
  "margin-bottom",
  "padding",
  "border",
  "border-left",
  "border-collapse",
  "border-radius",
  "text-align",
  "overflow-x",
];

/**
 * Produces inline-styled HTML (doocs/md publishing pattern) so pasting into
 * Apple Mail, Notion, Substack, or WeChat keeps crisp typography and tables.
 */
export function buildInlineStyledHtml(source: HTMLElement): string {
  const clone = source.cloneNode(true) as HTMLElement;
  const origNodes = [source, ...Array.from(source.querySelectorAll<HTMLElement>("*"))];
  const cloneNodes = [clone, ...Array.from(clone.querySelectorAll<HTMLElement>("*"))];

  for (let i = 0; i < origNodes.length && i < cloneNodes.length; i++) {
    const computed = window.getComputedStyle(origNodes[i]);
    const rules: string[] = [];
    for (const prop of INLINE_PROPS) {
      const val = computed.getPropertyValue(prop);
      if (val && val !== "none" && val !== "0px" && val !== "rgba(0, 0, 0, 0)") {
        rules.push(`${prop}:${val}`);
      }
    }
    if (rules.length > 0) {
      cloneNodes[i].setAttribute("style", rules.join(";"));
    }
    cloneNodes[i].removeAttribute("class");
    cloneNodes[i].removeAttribute("id");
  }

  return clone.outerHTML;
}

export async function copyStyledHtml(source: HTMLElement): Promise<void> {
  const styled = buildInlineStyledHtml(source);
  const plain = source.innerText;

  if (navigator.clipboard && typeof ClipboardItem !== "undefined") {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([styled], { type: "text/html" }),
        "text/plain": new Blob([plain], { type: "text/plain" }),
      }),
    ]);
    return;
  }

  await navigator.clipboard.writeText(plain);
}
