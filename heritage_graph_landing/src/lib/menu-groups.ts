import { APP_URL, CATEGORIES, exploreHref } from "./config";

export interface MenuLink {
  label: string;
  href: string;
}

export interface MenuGroup {
  title: string;
  links: MenuLink[];
}

function comingSoon(page: string): string {
  return `/coming-soon?page=${encodeURIComponent(page)}`;
}

/** Drawer navigation. Unbuilt pages go to the shared coming-soon page. */
export const MENU_GROUPS: MenuGroup[] = [
  {
    title: "Explore",
    links: [
      { label: "Browse all records", href: exploreHref() },
      { label: "Knowledge graph", href: `${APP_URL}/knowledge/entity` },
      { label: "Collections", href: comingSoon("collections") },
      { label: "Map", href: comingSoon("map") },
      { label: "Timeline", href: comingSoon("timeline") },
    ],
  },
  {
    title: "By theme",
    links: CATEGORIES.map((c) => ({ label: c.label, href: exploreHref(c.slug) })),
  },
  {
    title: "Learn",
    links: [
      { label: "Stories", href: comingSoon("stories") },
      { label: "Education", href: comingSoon("education") },
      { label: "Open data API", href: "/api" },
    ],
  },
  {
    title: "Visit",
    links: [
      { label: "Plan a visit", href: comingSoon("plan-a-visit") },
      { label: "Partners", href: comingSoon("partners") },
      { label: "Contribute", href: `${APP_URL}/contribute` },
    ],
  },
];
