import { APP_URL, exploreHref } from "./config";

export interface FooterLink {
  label: string;
  href: string;
}

export interface FooterColumn {
  title: string;
  links: FooterLink[];
}

/** Shared destination for pages that are not built yet. */
export function comingSoonHref(page: string): string {
  return `/coming-soon?page=${encodeURIComponent(page)}`;
}

const app = (path: string): string => `${APP_URL}${path}`;

export const FOOTER_COLUMNS: FooterColumn[] = [
  {
    title: "Explore",
    links: [
      { label: "All records", href: exploreHref() },
      { label: "Monuments", href: exploreHref("monuments") },
      { label: "Festivals", href: exploreHref("festivals") },
      { label: "Deities", href: exploreHref("deities") },
      { label: "People", href: exploreHref("persons") },
      { label: "Atlas", href: app("/atlas") },
      { label: "Collections", href: comingSoonHref("Collections") },
    ],
  },
  {
    title: "Learn",
    links: [
      { label: "Stories", href: app("/stories") },
      { label: "Methods", href: app("/methods") },
      { label: "Open data API", href: "/api" },
      { label: "Education", href: comingSoonHref("Education") },
    ],
  },
  {
    title: "About",
    links: [
      { label: "About HeritageGraph", href: app("/about") },
      { label: "Team", href: app("/team") },
      { label: "Community", href: app("/community/contributors") },
      { label: "Partners", href: app("/community/organizations") },
    ],
  },
  {
    title: "Support",
    links: [
      { label: "Contribute", href: app("/contribute") },
      { label: "Sign in", href: app("/auth/login") },
      { label: "Services", href: app("/services") },
      { label: "Help centre", href: comingSoonHref("Help centre") },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Privacy", href: app("/privacy") },
      { label: "Terms", href: app("/terms") },
      { label: "Licensing and credits", href: comingSoonHref("Licensing and credits") },
      { label: "Accessibility", href: comingSoonHref("Accessibility") },
    ],
  },
];
