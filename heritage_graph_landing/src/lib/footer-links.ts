import { APP_URL, exploreHref } from "./config";

export interface FooterLink {
  label: string;
  href: string;
}

export interface FooterColumn {
  title: string;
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
    links: [
      { label: "All records", href: exploreHref() },
      { label: "Monuments", href: exploreHref("monuments") },
      { label: "Festivals", href: exploreHref("festivals") },
      { label: "Deities", href: exploreHref("deities") },
      { label: "People", href: exploreHref("persons") },
      { label: "Heritage Museum", href: app("/atlas") },
      { label: "Stories (Experimental)", href: app("/stories") },
    ],
  },
  {
    title: "Learn",
    links: [
      { label: "Methods", href: app("/methods") },
      { label: "How it works", href: "/how-it-works" },
      { label: "Open data API", href: "/api" },
    ],
  },
  {
    title: "About",
    links: [
      { label: "About HeritageGraph", href: app("/about") },
      { label: "Team", href: app("/team") },
      { label: "Community", href: app("/community") },
    ],
  },
  {
    title: "Support",
    links: [
      { label: "Contribute", href: app("/contribute") },
      { label: "Sign in", href: app("/auth/login") },
      { label: "Services", href: app("/services") },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Privacy", href: app("/privacy") },
      { label: "Terms", href: app("/terms") },
    ],
  },
];
