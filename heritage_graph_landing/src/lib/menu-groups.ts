import { APP_URL, CATEGORIES, exploreHref } from "./config";

export interface MenuLink {
  label: string;
  href: string;
}

export interface MenuGroup {
  title: string;
  links: MenuLink[];
}

/** Drawer navigation. Only destinations that exist today; there is no placeholder route. */
export const MENU_GROUPS: MenuGroup[] = [
  {
    title: "Explore",
    links: [
      { label: "Browse all records", href: exploreHref() },
      { label: "My Collection", href: "/saved" },
      { label: "Atlas", href: `${APP_URL}/atlas` },
      { label: "Knowledge graph", href: `${APP_URL}/knowledge/entity` },
    ],
  },
  {
    title: "By category",
    links: CATEGORIES.map((c) => ({ label: c.label, href: exploreHref(c.slug) })),
  },
  {
    title: "Learn",
    links: [
      { label: "Stories", href: `${APP_URL}/stories` },
      { label: "Methods", href: `${APP_URL}/methods` },
      { label: "How it works", href: "/how-it-works" },
      { label: "Open data API", href: "/api" },
    ],
  },
  {
    title: "Take part",
    links: [
      { label: "Contribute", href: `${APP_URL}/contribute` },
      { label: "About HeritageGraph", href: `${APP_URL}/about` },
    ],
  },
];
