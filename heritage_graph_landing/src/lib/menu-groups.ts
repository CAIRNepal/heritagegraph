import type { HgIconName } from "@/components/hg-icon";

import { CATEGORY_ICON } from "./category-icons";
import type { HeritageCategory } from "./heritage-record";
import { APP_URL, CATEGORIES, exploreHref } from "./config";

export interface MenuLink {
  label: string;
  href: string;
  icon: HgIconName;
  /** Shown with an "Experimental" tag: the page is not finished. */
  experimental?: boolean;
}

export interface MenuGroup {
  title: string;
  links: MenuLink[];
  /** Short, many and alike (the categories): drawn as a compact two-column grid. */
  compact?: boolean;
}

/** Drawer navigation. Only destinations that exist today; there is no placeholder route. */
export const MENU_GROUPS: MenuGroup[] = [
  {
    title: "Explore",
    links: [
      { label: "Browse all records", href: exploreHref(), icon: "search" },
      { label: "My Collection", href: "/saved", icon: "artifact" },
      { label: "Heritage Museum", href: `${APP_URL}/atlas`, icon: "map" },
      { label: "Stories", href: `${APP_URL}/stories`, icon: "manuscript", experimental: true },
      { label: "Knowledge graph", href: `${APP_URL}/knowledge/entity`, icon: "graph" },
    ],
  },
  {
    title: "By category",
    compact: true,
    links: CATEGORIES.map((c) => ({ label: c.label, href: exploreHref(c.slug), icon: CATEGORY_ICON[c.slug as HeritageCategory] ?? "heritage-site" })),
  },
  {
    title: "Learn",
    links: [
      { label: "Methods", href: `${APP_URL}/methods`, icon: "provenance" },
      { label: "How it works", href: "/how-it-works", icon: "help" },
      { label: "Open data API", href: "/api", icon: "datasets" },
    ],
  },
  {
    title: "Take part",
    links: [
      { label: "Contribute", href: `${APP_URL}/contribute`, icon: "contribute" },
      { label: "About HeritageGraph", href: `${APP_URL}/about`, icon: "community" },
    ],
  },
];
