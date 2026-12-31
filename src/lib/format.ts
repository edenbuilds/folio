export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatError(err: unknown): string {
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function columnIndexToLabel(col: number): string {
  let n = col;
  let label = "";
  while (n >= 0) {
    label = String.fromCharCode((n % 26) + 65) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

export function isNumericString(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  // Match plain numbers, currency, percentages, and comma-formatted numbers.
  const normalized = trimmed.replace(/^[$€£¥+\-]\s*/, "").replace(/%$/, "").replace(/,/g, "");
  if (!normalized) return false;
  return /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(normalized);
}

export function isDarkColorScheme(): boolean {
  const preset = document.documentElement.dataset.themePreset;
  if (preset === "graphite-dark" || preset === "terminal-mono") return true;
  if (preset && preset !== "warm-editorial") return false;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}
