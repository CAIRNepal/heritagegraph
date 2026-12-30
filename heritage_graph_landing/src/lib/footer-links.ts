import { APP_URL, exploreHref } from "./config";
import type { HeritageCategory } from "./heritage-record";
import { CATEGORY_PLURAL } from "./page-layout";

export interface FooterLink {
  label: string;
  /** Message key (chrome area) for the label; `label` stays the English data value. */
  labelKey: string;
  href: string;
}

export interface FooterColumn {
  title: string;
  /** Message key (chrome area) for the title. */
  titleKey: string;
  links: FooterLink[];
}

const app = (path: string): string => `${APP_URL}${path}`;

/**
 * Every destination here exists today: a page of this site, or a page of the main app
 * (heritage_graph_ui). Do not add a link before its page exists; there is no placeholder route.
 */
export const FOOTER_COLUMNS: FooterColumn[] = [
  {
    title: "Explore",
    titleKey: "footer.groups.explore",
    links: [
      { label: "All records", labelKey: "footer.links.allRecords", href: exploreHref() },
      { label: "Monuments", labelKey: "footer.links.monuments", href: exploreHref("monuments") },
      { label: "Festivals", labelKey: "footer.links.festivals", href: exploreHref("festivals") },
      { label: "Deities", labelKey: "footer.links.deities", href: exploreHref("deities") },
      { label: "People", labelKey: "footer.links.people", href: exploreHref("persons") },
      { label: "Heritage Museum", labelKey: "footer.links.museum", href: app("/atlas") },
      { label: "Stories (Experimental)", labelKey: "footer.links.storiesExperimental", href: app("/stories") },
    ],
  },
  {
    title: "Learn",
    titleKey: "footer.groups.learn",
    links: [
      { label: "Methods", labelKey: "footer.links.methods", href: app("/methods") },
      { label: "How it works", labelKey: "footer.links.howItWorks", href: "/how-it-works" },
      { label: "Open data API", labelKey: "footer.links.api", href: "/api" },
    ],
  },
  {
    title: "About",
    titleKey: "footer.groups.about",
    links: [
      { label: "About HeritageGraph", labelKey: "footer.links.about", href: app("/about") },
      { label: "Team", labelKey: "footer.links.team", href: app("/team") },
      { label: "Community", labelKey: "footer.links.community", href: app("/community") },
    ],
  },
  {
    title: "Support",
    titleKey: "footer.groups.support",
    links: [
      { label: "Contribute", labelKey: "footer.links.contribute", href: app("/contribute") },
      { label: "Sign in", labelKey: "footer.links.signIn", href: app("/auth/login") },
      { label: "Services", labelKey: "footer.links.services", href: app("/services") },
    ],
  },
  {
    title: "Legal",
    titleKey: "footer.groups.legal",
    links: [
      { label: "Privacy", labelKey: "footer.links.privacy", href: app("/privacy") },
      { label: "Terms", labelKey: "footer.links.terms", href: app("/terms") },
    ],
  },
];

/** The footer with a link to each later category that has records, after "People". */
export function footerColumns(categories: HeritageCategory[]): FooterColumn[] {
  const extra: FooterLink[] = (["places", "traditions", "objects", "manuscripts", "documents"] as const)
    .filter((c) => categories.includes(c))
    .map((c) => ({ label: CATEGORY_PLURAL[c], labelKey: `footer.links.${c}`, href: exploreHref(c) }));
  return FOOTER_COLUMNS.map((column) => {
    const at = column.links.findIndex((l) => l.href === exploreHref("persons"));
    if (at < 0) return column;
    return { ...column, links: [...column.links.slice(0, at + 1), ...extra, ...column.links.slice(at + 1)] };
  });
}
