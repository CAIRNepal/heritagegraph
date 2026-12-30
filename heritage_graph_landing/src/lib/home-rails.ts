import { CATEGORIES_IN_ORDER, type HeritageCategory, type RecordCard } from "./heritage-record";
import { CATEGORY_PLURAL } from "./page-layout";

export interface HomeRail {
  key: string;
  title: string;
  /** Message key for the title; `title` stays the English data value. */
  titleKey: string;
  subtitle: string;
  subtitleKey: string;
  href: string;
  items: RecordCard[];
}

export interface HomeSelection {
  featured: RecordCard | undefined;
  upNext: RecordCard[];
  rails: HomeRail[];
}

export interface HomeOptions {
  /** Rotates the featured record; pass e.g. the day number so it changes daily but is stable within a day. */
  seed?: number;
  upNext?: number;
  railLength?: number;
}

const CATEGORY_SUBTITLE: Record<HeritageCategory, string> = {
  monuments: "Temples, stupas and squares",
  festivals: "Calendar highlights",
  deities: "Gods and goddesses",
  persons: "Makers, patrons and scholars",
  guthis: "Community trusts",
  rituals: "Living practices",
  places: "Where heritage stands",
  traditions: "Religions, arts and crafts",
  iconography: "Images of the sacred",
  events: "Moments that shaped heritage",
  objects: "Museum pieces and inscriptions",
  manuscripts: "Catalogued texts and where they are kept",
  documents: "Publications and archival records",
};

/** Records with an image first, then the rest; each id once; order otherwise kept. */
export function imagesFirst(items: RecordCard[]): RecordCard[] {
  const seen = new Set<string>();
  const unique = items.filter((r) => !seen.has(r.slug) && !!seen.add(r.slug));
  return [...unique.filter((r) => r.image), ...unique.filter((r) => !r.image)];
}

/** A stable day number, for rotating the featured record. */
export function dayNumber(now: Date = new Date()): number {
  return Math.floor(now.getTime() / 86_400_000);
}

/**
 * Pure home-page selection from per-category lists. The featured record rotates
 * with `seed` among records that have an image; nothing is ranked by score.
 */
export function selectHomeRails(
  byCategory: Partial<Record<HeritageCategory, RecordCard[]>>,
  { seed = 0, upNext = 3, railLength = 12 }: HomeOptions = {},
): HomeSelection {
  const rails: HomeRail[] = [];
  for (const category of CATEGORIES_IN_ORDER) {
    const items = imagesFirst(byCategory[category] ?? []).slice(0, railLength);
    if (items.length === 0) continue;
    rails.push({
      key: category,
      title: CATEGORY_PLURAL[category],
      titleKey: `home.categories.${category}`,
      subtitle: CATEGORY_SUBTITLE[category],
      subtitleKey: `home.rails.subtitle.${category}`,
      href: `/explore?category=${category}`,
      items,
    });
  }

  const pool = rails.flatMap((r) => r.items).filter((r) => r.image);
  if (pool.length === 0) return { featured: undefined, upNext: [], rails };
  const start = ((seed % pool.length) + pool.length) % pool.length;
  const rotated = [...pool.slice(start), ...pool.slice(0, start)];
  const [featured, ...rest] = rotated;
  // A taste of the other categories, not the featured record's neighbours (who sit in the rail below).
  const seen = new Set<HeritageCategory>([featured.category]);
  const fromOthers = rest.filter((r) => !seen.has(r.category) && !!seen.add(r.category));
  const picks = [...fromOthers, ...rest.filter((r) => !fromOthers.includes(r))];
  return { featured, upNext: picks.slice(0, upNext), rails };
}
