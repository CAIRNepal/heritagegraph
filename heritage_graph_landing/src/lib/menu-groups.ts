import type { HgIconName } from "@/components/hg-icon";

import { CATEGORY_ICON } from "./category-icons";
import { offeredCategories, type HeritageCategory } from "./heritage-record";
import { APP_URL, CATEGORIES, exploreHref } from "./config";

export interface MenuLink {
  label: string;
  /** Message key (chrome area) for the label; `label` stays the English data value. */
  labelKey: string;
  href: string;
  icon: HgIconName;
  /** Shown with an "Experimental" tag: the page is not finished. */
  experimental?: boolean;
}

export interface MenuGroup {
  title: string;
  /** Message key (chrome area) for the title. */
  titleKey: string;
  links: MenuLink[];
  /** Short, many and alike (the categories): drawn as a compact two-column grid. */
  compact?: boolean;
}

/** Drawer navigation. Only destinations that exist today; there is no placeholder route. */
export function menuGroups(categories: HeritageCategory[] = offeredCategories()): MenuGroup[] {
  const listed = CATEGORIES.filter((c) => (categories as string[]).includes(c.slug));
  return [
  {
    title: "Explore",
    titleKey: "menu.groups.explore",
    links: [
      { label: "Browse all records", labelKey: "menu.links.browseAll", href: exploreHref(), icon: "search" },
      { label: "My Collection", labelKey: "menu.links.myCollection", href: "/saved", icon: "artifact" },
      { label: "Heritage Museum", labelKey: "menu.links.museum", href: `${APP_URL}/atlas`, icon: "map" },
      { label: "Stories", labelKey: "menu.links.stories", href: `${APP_URL}/stories`, icon: "manuscript", experimental: true },
      { label: "Knowledge graph", labelKey: "menu.links.knowledgeGraph", href: `${APP_URL}/knowledge/entity`, icon: "graph" },
    ],
  },
  {
    title: "By category",
    titleKey: "menu.groups.byCategory",
    compact: true,
    links: listed.map((c) => ({ label: c.label, labelKey: `menu.cat.${c.slug}`, href: exploreHref(c.slug), icon: CATEGORY_ICON[c.slug as HeritageCategory] ?? "heritage-site" })),
  },
  {
    title: "Learn",
    titleKey: "menu.groups.learn",
    links: [
      { label: "Methods", labelKey: "menu.links.methods", href: `${APP_URL}/methods`, icon: "provenance" },
      { label: "How it works", labelKey: "menu.links.howItWorks", href: "/how-it-works", icon: "help" },
      { label: "Open data API", labelKey: "menu.links.openDataApi", href: "/api", icon: "datasets" },
    ],
  },
  {
    title: "Take part",
    titleKey: "menu.groups.takePart",
    links: [
      { label: "Contribute", labelKey: "menu.links.contribute", href: `${APP_URL}/contribute`, icon: "contribute" },
      { label: "About HeritageGraph", labelKey: "menu.links.about", href: `${APP_URL}/about`, icon: "community" },
    ],
  },
  ];
}

export const MENU_GROUPS: MenuGroup[] = menuGroups();
