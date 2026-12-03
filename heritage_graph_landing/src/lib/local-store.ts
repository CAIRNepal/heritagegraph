/**
 * Typed localStorage store for saved, visited and recently viewed records.
 * Safe when storage is unavailable or corrupt. Works with useSyncExternalStore:
 * `subscribe` + `getSnapshot` (stable reference until data changes).
 */

export const RECENT_CAP = 12;

const KEYS = { saved: "hg.saved", visited: "hg.visited", recent: "hg.recent" } as const;

export interface LocalSnapshot {
  saved: string[];
  visited: string[];
  recent: string[];
}

export const EMPTY_SNAPSHOT: LocalSnapshot = { saved: [], visited: [], recent: [] };

type Field = keyof typeof KEYS;

const listeners = new Set<() => void>();
let cache: { raw: string; snap: LocalSnapshot } | null = null;

function storage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> | null {
  try {
    return typeof localStorage === "undefined" || localStorage === null ? null : localStorage;
  } catch {
    return null;
  }
}

function readRaw(field: Field): string {
  try {
    return storage()?.getItem(KEYS[field]) ?? "";
  } catch {
    return "";
  }
}

function parse(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function write(field: Field, list: string[]): void {
  try {
    const s = storage();
    if (!s) return;
    if (list.length === 0) s.removeItem(KEYS[field]);
    else s.setItem(KEYS[field], JSON.stringify(list));
  } catch {
    // Storage full or denied: the feature degrades to a no-op.
  }
}

function emit(): void {
  listeners.forEach((l) => l());
}

export function getSnapshot(): LocalSnapshot {
  const raws = [readRaw("saved"), readRaw("visited"), readRaw("recent")];
  const key = raws.join("\u0000");
  if (cache && cache.raw === key) return cache.snap;
  const snap: LocalSnapshot = {
    saved: parse(raws[0]),
    visited: parse(raws[1]),
    recent: parse(raws[2]),
  };
  const next = snap.saved.length + snap.visited.length + snap.recent.length === 0 ? EMPTY_SNAPSHOT : snap;
  cache = { raw: key, snap: next };
  return next;
}

/** Server snapshot for useSyncExternalStore. */
export function getServerSnapshot(): LocalSnapshot {
  return EMPTY_SNAPSHOT;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || Object.values(KEYS).includes(e.key as (typeof KEYS)[Field])) listener();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

function toggle(field: "saved" | "visited", slug: string): void {
  const list = getSnapshot()[field];
  write(field, list.includes(slug) ? list.filter((s) => s !== slug) : [slug, ...list]);
  emit();
}

export function toggleSaved(slug: string): void {
  toggle("saved", slug);
}

export function toggleVisited(slug: string): void {
  toggle("visited", slug);
}

/** Log a record view: newest first, de-duplicated, capped at RECENT_CAP. */
export function recordView(slug: string): void {
  const rest = getSnapshot().recent.filter((s) => s !== slug);
  write("recent", [slug, ...rest].slice(0, RECENT_CAP));
  emit();
}

export function clearRecent(): void {
  write("recent", []);
  emit();
}

export function clearAll(): void {
  (Object.keys(KEYS) as Field[]).forEach((f) => write(f, []));
  emit();
}
