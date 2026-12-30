import { CATEGORIES } from "./config";
import { offeredCategories, type HeritageCategory, type RecordCard } from "./heritage-record";

/** Search scope: everything, or one category. */
export type SearchScope = "all" | HeritageCategory;

export interface ScopeOption {
  key: SearchScope;
  label: string;
}

export function searchScopes(categories: HeritageCategory[] = offeredCategories()): ScopeOption[] {
  return [
    { key: "all", label: "All" },
    ...CATEGORIES.filter((c) => (categories as string[]).includes(c.slug)).map((c) => ({
      key: c.slug as HeritageCategory,
      label: c.label,
    })),
  ];
}

export const SEARCH_SCOPES: ScopeOption[] = searchScopes();

export function scopeCategory(scope: SearchScope): HeritageCategory | undefined {
  return scope === "all" ? undefined : scope;
}

/**
 * The visitor's language choice. "tr" switches the interface to Turkish and
 * emphasises Turkish record names; "ne" keeps the interface English and
 * emphasises Nepali names (the Nepali interface is paused, ADR 0003).
 */
export type RecordLanguage = "en" | "ne" | "tr";

export interface Suggestion {
  slug: string;
  primary: string;
  secondary: string;
  type: string;
  location: string;
  href: string;
  image?: RecordCard["image"];
}

const ALSO_KNOWN_AS: Record<RecordLanguage, string> = {
  en: "Also known as",
  ne: "Also known as",
  tr: "Ayrıca bilinen adı:",
};

/** The record's name in the chosen language, or "" when it has none. */
export function recordNameIn(r: Pick<RecordCard, "name" | "nameNe" | "labels">, language: RecordLanguage): string {
  if (language === "en") return r.name;
  if (language === "ne") return r.nameNe || r.labels?.ne || "";
  return r.labels?.[language] ?? "";
}

export function toSuggestions(records: RecordCard[], language: RecordLanguage): Suggestion[] {
  return records.map((r) => {
    const chosen = recordNameIn(r, language);
    const other = chosen && chosen !== r.name;
    return {
      slug: r.slug,
      primary: other ? chosen : r.name,
      // The other-language name when we have one; otherwise the record's own name is enough.
      secondary: r.matchedLabel
        ? `${ALSO_KNOWN_AS[language]} ${r.matchedLabel}`
        : other
          ? r.name
          : r.nameNe,
      type: r.type,
      location: r.location,
      href: `/heritage/${r.slug}`,
      image: r.image,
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
