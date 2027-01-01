/**
 * Browser-local drafts for schema-driven OntologyForm (new entries only).
 * Keys are namespaced so they do not collide with other app storage.
 *
 * Primary store: IndexedDB via `idb-keyval` (offline-friendly).
 * Legacy: same keys may exist in `localStorage`; on read we migrate then remove.
 */

import { get, set, del, entries } from "idb-keyval";

const STORAGE_PREFIX = "heritagegraph:ontologyFormDraft:v1:";
const IDB_STORE_HINT = "ontology-form-drafts";

export interface OntologyFormDraftPayload {
  formData: Record<string, unknown>;
  schemaVersion: string | null;
  savedAt: string;
}

export function buildOntologyFormDraftStorageKey(opts: {
  userKey: string;
  ontologyClassKey: string;
  mode: "new" | "edit";
  recordId?: string | null;
}): string {
  const safeUser = opts.userKey.trim() || "anon";
  const modePart =
    opts.mode === "edit" && opts.recordId
      ? `edit:${encodeURIComponent(opts.recordId)}`
      : "new";
  return `${STORAGE_PREFIX}${safeUser}:${opts.ontologyClassKey}:${modePart}`;
}

function migrateFromLocalStorage(storageKey: string): OntologyFormDraftPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OntologyFormDraftPayload;
    if (!parsed || typeof parsed !== "object" || parsed.formData == null) {
      return null;
    }
    window.localStorage.removeItem(storageKey);
    return parsed;
  } catch {
    return null;
  }
}

export async function loadOntologyFormDraft(
  storageKey: string
): Promise<OntologyFormDraftPayload | null> {
  if (typeof window === "undefined") return null;
  try {
    const fromIdb = await get<OntologyFormDraftPayload>(storageKey);
    if (fromIdb && typeof fromIdb === "object" && fromIdb.formData != null) {
      return fromIdb;
    }
  } catch {
    // IndexedDB unavailable (private mode, SSR) — fall through
  }
  const migrated = migrateFromLocalStorage(storageKey);
  if (migrated) {
    try {
      await set(storageKey, migrated);
    } catch {
      // ignore
    }
  }
  return migrated;
}

/** Sync wrapper for call sites that expect immediate read (legacy). Prefer async. */
export function loadOntologyFormDraftSync(storageKey: string): OntologyFormDraftPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OntologyFormDraftPayload;
    if (!parsed || typeof parsed !== "object" || parsed.formData == null) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function saveOntologyFormDraft(
  storageKey: string,
  payload: OntologyFormDraftPayload
): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    await set(storageKey, payload);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
  } catch {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // Quota / private mode — ignore
    }
  }
}

/** @deprecated Prefer async `saveOntologyFormDraft` */
export function saveOntologyFormDraftSync(
  storageKey: string,
  payload: OntologyFormDraftPayload
): void {
  void saveOntologyFormDraft(storageKey, payload);
}

export async function clearOntologyFormDraft(storageKey: string): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    await del(storageKey);
  } catch {
    // ignore
  }
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // ignore
  }
}

export interface SavedOntologyFormDraft {
  storageKey: string;
  /** Registry key of the type being drafted, e.g. `festival`. */
  classKey: string;
  /** What the contributor called it, or "" when it has no name yet. */
  title: string;
  savedAt: string;
}

/** True when a form value holds something a person entered. Opening a form saves `{}`. */
function hasContent(value: unknown): boolean {
  if (typeof value === "string") return value.trim() !== "";
  if (typeof value === "number") return true;
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.some(hasContent);
  if (value && typeof value === "object") return Object.values(value).some(hasContent);
  return false;
}

function describeDraft(
  storageKey: string,
  userPrefix: string,
  payload: unknown,
): SavedOntologyFormDraft | null {
  if (!storageKey.startsWith(userPrefix)) return null;
  const match = /^([a-z0-9_]+):new$/i.exec(storageKey.slice(userPrefix.length));
  const draft = payload as Partial<OntologyFormDraftPayload> | null;
  if (!match || !draft || typeof draft !== "object" || !hasContent(draft.formData)) return null;
  const named = draft.formData?.name || draft.formData?.title;
  return {
    storageKey,
    classKey: match[1],
    title: typeof named === "string" ? named.trim() : "",
    savedAt: typeof draft.savedAt === "string" ? draft.savedAt : "",
  };
}

/**
 * New-entry drafts this browser holds for one user, newest first. Untouched
 * forms and other users' drafts are left out.
 */
export async function listOntologyFormDrafts(userKey: string): Promise<SavedOntologyFormDraft[]> {
  const user = userKey.trim();
  if (typeof window === "undefined" || !user) return [];
  const prefix = `${STORAGE_PREFIX}${user}:`;
  const found = new Map<string, SavedOntologyFormDraft>();
  try {
    // Drafts that fell back to localStorage because IndexedDB refused the write.
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      const draft = describeDraft(key, prefix, JSON.parse(window.localStorage.getItem(key) ?? "null"));
      if (draft) found.set(key, draft);
    }
  } catch {
    // Unreadable storage: nothing to offer
  }
  try {
    for (const [key, payload] of await entries<string, unknown>()) {
      const draft = typeof key === "string" ? describeDraft(key, prefix, payload) : null;
      if (draft) found.set(draft.storageKey, draft);
    }
  } catch {
    // IndexedDB unavailable (private mode)
  }
  return [...found.values()].sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

/** Export store hint for debugging / docs */
export const ONTOLOGY_FORM_DRAFTS_STORE = IDB_STORE_HINT;
