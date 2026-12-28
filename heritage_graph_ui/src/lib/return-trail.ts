/**
 * Remembers which profile list a record was opened from, so the record page can
 * offer the way back and the list can point out the row again. It lives in
 * sessionStorage, not the URL, so public record links stay clean.
 */
export const PROFILE_TABS = ["contributions", "reviews", "comments", "activity"] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];

export interface ReturnTrail {
  /** The exact list: path, tab, page and filters. */
  href: string;
  name: string;
  tab: ProfileTab;
  /** Id in the opened page's path; the way back shows only there. */
  recordId: string;
  rowKey: string;
}

const KEY = "hg:return-trail";

function isTrail(value: unknown): value is ReturnTrail {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.href === "string" &&
    /^\/(users|platform-admin\/users)\//.test(v.href) &&
    typeof v.name === "string" &&
    PROFILE_TABS.includes(v.tab as ProfileTab) &&
    typeof v.recordId === "string" &&
    v.recordId.length > 0 &&
    typeof v.rowKey === "string"
  );
}

export function saveTrail(trail: ReturnTrail): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(trail));
  } catch {
    // Storage blocked: the browser's Back button still works.
  }
}

export function readTrail(): ReturnTrail | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "null");
    return isTrail(value) ? value : null;
  } catch {
    return null;
  }
}

export function clearTrail(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}
