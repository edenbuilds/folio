export interface DocComment {
  id: string;
  text: string;
  anchor?: string;
  resolved: boolean;
  createdAt: string;
}

const COMMENTS_KEY_PREFIX = "folio.comments.v1:";

export function commentsStorageKey(filePath: string): string {
  return `${COMMENTS_KEY_PREFIX}${filePath.trim()}`;
}

export function createCommentId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `cmt-${Date.now().toString(36)}-${rand}`;
}

export function loadDocComments(filePath: string | null): DocComment[] {
  if (!filePath || !filePath.trim()) return [];
  try {
    if (typeof window === "undefined" || !window.localStorage) return [];
    const raw = window.localStorage.getItem(commentsStorageKey(filePath));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is DocComment =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as DocComment).id === "string" &&
        typeof (item as DocComment).text === "string" &&
        typeof (item as DocComment).resolved === "boolean" &&
        typeof (item as DocComment).createdAt === "string"
    );
  } catch {
    return [];
  }
}

export function saveDocComments(filePath: string | null, comments: DocComment[]): void {
  if (!filePath || !filePath.trim()) return;
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    const key = commentsStorageKey(filePath);
    if (comments.length === 0) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(comments));
    }
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}
