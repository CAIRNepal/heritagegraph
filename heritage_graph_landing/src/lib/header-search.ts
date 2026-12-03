import { CATEGORIES } from "./config";
import type { HeritageCategory, HeritageRecord } from "./heritage-record";

/** Search scope: everything, or one of the six categories. */
export type SearchScope = "all" | HeritageCategory;

export interface ScopeOption {
  key: SearchScope;
  label: string;
}

export const SEARCH_SCOPES: ScopeOption[] = [
  { key: "all", label: "All" },
  ...CATEGORIES.map((c) => ({ key: c.slug as HeritageCategory, label: c.label })),
];

export function scopeCategory(scope: SearchScope): HeritageCategory | undefined {
  return scope === "all" ? undefined : scope;
}

/** Which record name is emphasised in suggestions. UI chrome stays English. */
export type RecordLanguage = "en" | "ne";

export interface Suggestion {
  slug: string;
  primary: string;
  secondary: string;
  type: string;
  period: string;
  href: string;
}

export function toSuggestions(records: HeritageRecord[], language: RecordLanguage): Suggestion[] {
  return records.map((r) => {
    const ne = language === "ne";
    return {
      slug: r.slug,
      primary: ne ? r.nameNe : r.name,
      secondary: ne ? `${r.name} · ${r.transliteration}` : `${r.nameNe} · ${r.transliteration}`,
      type: CATEGORIES.find((c) => c.slug === r.category)?.label ?? r.category,
      period: r.period,
      href: `/heritage/${r.slug}`,
    };
  });
}

export type SearchKeyAction =
  | { type: "move"; index: number }
  | { type: "select"; index: number }
  | { type: "submit" }
  | { type: "close" };

/** Keyboard behaviour of the search combobox as a pure function. */
export function searchKeyAction(
  key: string,
  state: { active: number; count: number },
): SearchKeyAction | null {
  const { active, count } = state;
  switch (key) {
    case "ArrowDown":
      return count === 0 ? null : { type: "move", index: active + 1 >= count ? 0 : active + 1 };
    case "ArrowUp":
      return count === 0 ? null : { type: "move", index: active <= 0 ? count - 1 : active - 1 };
    case "Enter":
      return active >= 0 && active < count ? { type: "select", index: active } : { type: "submit" };
    case "Escape":
      return { type: "close" };
    default:
      return null;
  }
}

/** True when keystrokes belong to the element (so the `/` shortcut must not fire). */
export function isTypingTarget(
  el: { tagName: string; isContentEditable?: boolean } | null | undefined,
): boolean {
  if (!el) return false;
  if (el.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName.toUpperCase());
}

/** Focus-trap helper: index to focus on Tab, or null to let the browser move focus. */
export function trapTabTarget(args: { index: number; count: number; shift: boolean }): number | null {
  const { index, count, shift } = args;
  if (count === 0) return null;
  if (index < 0) return shift ? count - 1 : 0;
  if (shift && index === 0) return count - 1;
  if (!shift && index === count - 1) return 0;
  return null;
}
