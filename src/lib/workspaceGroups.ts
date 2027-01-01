export const WORKSPACE_GROUPS_STORAGE_KEY = "folio.workspace.groups.v1";

export const FORMAT_FILTER_CHIPS = [
  "All",
  "MD",
  "DOCX",
  "PDF",
  "XLSX",
  "CSV",
  "PPTX",
  "IMG",
  "JSON",
  "ZIP",
] as const;

export type FormatFilterChip = (typeof FORMAT_FILTER_CHIPS)[number];

export const GROUP_ACCENT_COLORS = [
  "#3760F9",
  "#17161B",
  "#6C69F4",
  "#2F8F6B",
  "#B45309",
  "#475569",
] as const;

export interface WorkspaceGroup {
  id: string;
  name: string;
  filePaths: string[];
  color?: string;
  createdAt: number;
  expanded: boolean;
}

export interface WorkspaceGroupsState {
  groups: WorkspaceGroup[];
  pinnedPaths: string[];
  tagsByPath: Record<string, string[]>;
}

const MAX_TAG_LENGTH = 24;
const MAX_TAGS_PER_FILE = 8;

let idCounter = 0;
function makeGroupId(): string {
  idCounter += 1;
  return `grp-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

export function createEmptyWorkspaceGroupsState(): WorkspaceGroupsState {
  return {
    groups: [],
    pinnedPaths: [],
    tagsByPath: {},
  };
}

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, "")
    .replace(/\s+/g, "-")
    .slice(0, MAX_TAG_LENGTH)
    .toLowerCase();
}

export function loadWorkspaceGroups(
  storage?: Pick<Storage, "getItem"> | null
): WorkspaceGroupsState {
  const fallback = createEmptyWorkspaceGroupsState();
  try {
    const store =
      storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    const raw = store?.getItem(WORKSPACE_GROUPS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<WorkspaceGroupsState>;
    const groups: WorkspaceGroup[] = [];
    if (Array.isArray(parsed.groups)) {
      const seenIds = new Set<string>();
      for (const item of parsed.groups) {
        if (!item || typeof item !== "object") continue;
        const g = item as Partial<WorkspaceGroup>;
        const id = typeof g.id === "string" && g.id.trim() ? g.id.trim() : makeGroupId();
        const name = typeof g.name === "string" ? g.name.trim() : "";
        if (!name || seenIds.has(id)) continue;
        seenIds.add(id);
        const filePaths: string[] = [];
        if (Array.isArray(g.filePaths)) {
          for (const p of g.filePaths) {
            if (typeof p === "string" && p.trim() && !filePaths.includes(p)) {
              filePaths.push(p);
            }
          }
        }
        groups.push({
          id,
          name,
          filePaths,
          color: typeof g.color === "string" ? g.color : undefined,
          createdAt:
            typeof g.createdAt === "number" && Number.isFinite(g.createdAt)
              ? g.createdAt
              : Date.now(),
          expanded: typeof g.expanded === "boolean" ? g.expanded : true,
        });
      }
    }

    const pinnedPaths: string[] = [];
    if (Array.isArray(parsed.pinnedPaths)) {
      for (const p of parsed.pinnedPaths) {
        if (typeof p === "string" && p.trim() && !pinnedPaths.includes(p)) {
          pinnedPaths.push(p);
        }
      }
    }

    const tagsByPath: Record<string, string[]> = {};
    if (parsed.tagsByPath && typeof parsed.tagsByPath === "object") {
      for (const [filePath, list] of Object.entries(parsed.tagsByPath)) {
        if (!filePath || !Array.isArray(list)) continue;
        const cleaned: string[] = [];
        for (const t of list) {
          if (typeof t !== "string") continue;
          const nt = normalizeTag(t);
          if (nt && !cleaned.includes(nt) && cleaned.length < MAX_TAGS_PER_FILE) {
            cleaned.push(nt);
          }
        }
        if (cleaned.length > 0) {
          tagsByPath[filePath] = cleaned;
        }
      }
    }

    return { groups, pinnedPaths, tagsByPath };
  } catch {
    return fallback;
  }
}

export function saveWorkspaceGroups(
  state: WorkspaceGroupsState,
  storage?: Pick<Storage, "setItem"> | null
): void {
  try {
    const store =
      storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    store?.setItem(WORKSPACE_GROUPS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in sandboxed webviews.
  }
}

export function createGroup(
  state: WorkspaceGroupsState,
  rawName: string,
  color?: string
): { state: WorkspaceGroupsState; group: WorkspaceGroup | null } {
  const name = rawName.trim();
  if (!name) return { state, group: null };
  const chosenColor =
    color ?? GROUP_ACCENT_COLORS[state.groups.length % GROUP_ACCENT_COLORS.length];
  const group: WorkspaceGroup = {
    id: makeGroupId(),
    name,
    filePaths: [],
    color: chosenColor,
    createdAt: Date.now(),
    expanded: true,
  };
  return {
    state: {
      ...state,
      groups: [...state.groups, group],
    },
    group,
  };
}

export function renameGroup(
  state: WorkspaceGroupsState,
  groupId: string,
  rawName: string
): WorkspaceGroupsState {
  const name = rawName.trim();
  if (!name) return state;
  let changed = false;
  const groups = state.groups.map((g) => {
    if (g.id !== groupId || g.name === name) return g;
    changed = true;
    return { ...g, name };
  });
  return changed ? { ...state, groups } : state;
}

export function deleteGroup(
  state: WorkspaceGroupsState,
  groupId: string
): WorkspaceGroupsState {
  const next = state.groups.filter((g) => g.id !== groupId);
  if (next.length === state.groups.length) return state;
  return { ...state, groups: next };
}

export function toggleGroupExpanded(
  state: WorkspaceGroupsState,
  groupId: string
): WorkspaceGroupsState {
  return {
    ...state,
    groups: state.groups.map((g) =>
      g.id === groupId ? { ...g, expanded: !g.expanded } : g
    ),
  };
}

export function addFileToGroup(
  state: WorkspaceGroupsState,
  groupId: string,
  filePath: string
): WorkspaceGroupsState {
  const trimmed = filePath.trim();
  if (!trimmed) return state;
  let changed = false;
  const groups = state.groups.map((g) => {
    if (g.id !== groupId) return g;
    if (g.filePaths.includes(trimmed)) return g;
    changed = true;
    return { ...g, filePaths: [...g.filePaths, trimmed], expanded: true };
  });
  return changed ? { ...state, groups } : state;
}

export function removeFileFromGroup(
  state: WorkspaceGroupsState,
  groupId: string,
  filePath: string
): WorkspaceGroupsState {
  let changed = false;
  const groups = state.groups.map((g) => {
    if (g.id !== groupId) return g;
    const filtered = g.filePaths.filter((p) => p !== filePath);
    if (filtered.length === g.filePaths.length) return g;
    changed = true;
    return { ...g, filePaths: filtered };
  });
  return changed ? { ...state, groups } : state;
}

export function moveFileBetweenGroups(
  state: WorkspaceGroupsState,
  fromGroupId: string | null,
  toGroupId: string,
  filePath: string
): WorkspaceGroupsState {
  const trimmed = filePath.trim();
  if (!trimmed || fromGroupId === toGroupId) return state;
  const hasTarget = state.groups.some((g) => g.id === toGroupId);
  if (!hasTarget) return state;

  const groups = state.groups.map((g) => {
    if (fromGroupId && g.id === fromGroupId) {
      return { ...g, filePaths: g.filePaths.filter((p) => p !== trimmed) };
    }
    if (g.id === toGroupId) {
      if (g.filePaths.includes(trimmed)) return { ...g, expanded: true };
      return { ...g, filePaths: [...g.filePaths, trimmed], expanded: true };
    }
    return g;
  });
  return { ...state, groups };
}

export function getGroupsForFile(
  state: WorkspaceGroupsState,
  filePath: string | null
): WorkspaceGroup[] {
  if (!filePath) return [];
  return state.groups.filter((g) => g.filePaths.includes(filePath));
}

export function getPrimaryGroupForFile(
  state: WorkspaceGroupsState,
  filePath: string | null
): WorkspaceGroup | null {
  if (!filePath) return null;
  for (const g of state.groups) {
    if (g.filePaths.includes(filePath)) return g;
  }
  return null;
}

export function isFilePinned(
  state: WorkspaceGroupsState,
  filePath: string | null
): boolean {
  if (!filePath) return false;
  return state.pinnedPaths.includes(filePath);
}

export function togglePinFile(
  state: WorkspaceGroupsState,
  filePath: string
): WorkspaceGroupsState {
  const trimmed = filePath.trim();
  if (!trimmed) return state;
  const exists = state.pinnedPaths.includes(trimmed);
  const pinnedPaths = exists
    ? state.pinnedPaths.filter((p) => p !== trimmed)
    : [trimmed, ...state.pinnedPaths];
  return { ...state, pinnedPaths };
}

export function sortWithPinnedFirst<T extends { path: string | null }>(
  items: T[],
  pinnedPaths: string[]
): T[] {
  if (pinnedPaths.length === 0) return items;
  const pinSet = new Set(pinnedPaths);
  const pinned: T[] = [];
  const rest: T[] = [];
  for (const item of items) {
    if (item.path && pinSet.has(item.path)) {
      pinned.push(item);
    } else {
      rest.push(item);
    }
  }
  return [...pinned, ...rest];
}

export function getFileTags(
  state: WorkspaceGroupsState,
  filePath: string | null
): string[] {
  if (!filePath) return [];
  return state.tagsByPath[filePath] ?? [];
}

export function addFileTag(
  state: WorkspaceGroupsState,
  filePath: string,
  rawTag: string
): WorkspaceGroupsState {
  const trimmedPath = filePath.trim();
  const tag = normalizeTag(rawTag);
  if (!trimmedPath || !tag) return state;
  const existing = state.tagsByPath[trimmedPath] ?? [];
  if (existing.includes(tag) || existing.length >= MAX_TAGS_PER_FILE) return state;
  return {
    ...state,
    tagsByPath: {
      ...state.tagsByPath,
      [trimmedPath]: [...existing, tag],
    },
  };
}

export function removeFileTag(
  state: WorkspaceGroupsState,
  filePath: string,
  rawTag: string
): WorkspaceGroupsState {
  const existing = state.tagsByPath[filePath];
  if (!existing) return state;
  const tag = normalizeTag(rawTag);
  const next = existing.filter((t) => t !== tag);
  if (next.length === existing.length) return state;
  const tagsByPath = { ...state.tagsByPath };
  if (next.length === 0) {
    delete tagsByPath[filePath];
  } else {
    tagsByPath[filePath] = next;
  }
  return { ...state, tagsByPath };
}

export function matchesFormatFilter(
  badge: string,
  filter: FormatFilterChip
): boolean {
  if (filter === "All") return true;
  const upper = badge.toUpperCase();
  if (filter === "CSV") {
    return upper === "CSV" || upper === "TSV";
  }
  return upper === filter;
}

export function countMatchesForFilter(
  badges: string[],
  filter: FormatFilterChip
): number {
  if (filter === "All") return badges.length;
  let count = 0;
  for (const b of badges) {
    if (matchesFormatFilter(b, filter)) count += 1;
  }
  return count;
}
