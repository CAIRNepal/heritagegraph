import type { HeritageCategory, HeritageRecord } from "./heritage-record";
import { CATEGORY_PLURAL } from "./page-layout";

export interface HomeRail {
  key: string;
  title: string;
  subtitle: string;
  href: string;
  items: HeritageRecord[];
}

export interface HomeSelection {
  featured: HeritageRecord | undefined;
  upNext: HeritageRecord[];
  rails: HomeRail[];
}

export interface HomeOptions {
  upNext?: number;
  featuredLimit?: number;
}

const CATEGORY_ORDER: HeritageCategory[] = ["monuments", "festivals", "deities", "persons", "guthis", "rituals"];

const CATEGORY_SUBTITLE: Record<HeritageCategory, string> = {
  monuments: "Temples, stupas and squares",
  festivals: "Calendar highlights",
  deities: "Gods and goddesses",
  persons: "Makers, patrons and scholars",
  guthis: "Community trusts",
  rituals: "Living practices",
};

/**
 * Pure home-page selection. Input is already editorially ordered by the record
 * source; this never reorders by any score, it only groups and slices.
 */
export function selectHomeRails(records: HeritageRecord[], options: HomeOptions = {}): HomeSelection {
  const { upNext = 3, featuredLimit = 8 } = options;
  const [featured, ...rest] = records;
  if (!featured) return { featured: undefined, upNext: [], rails: [] };

  const rails: HomeRail[] = [
    {
      key: "featured",
      title: "Featured heritage",
      subtitle: "Chosen by our editors",
      href: "/explore",
      items: records.slice(0, featuredLimit),
    },
  ];
  for (const category of CATEGORY_ORDER) {
    const items = records.filter((r) => r.category === category);
    if (items.length === 0) continue;
    rails.push({
      key: category,
      title: CATEGORY_PLURAL[category],
      subtitle: CATEGORY_SUBTITLE[category],
      href: `/explore?category=${category}`,
      items,
    });
  }
  return { featured, upNext: rest.slice(0, upNext), rails };
}
