function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/**
 * Backend base URL for **server-side** reads (pages, route handlers, sitemap).
 * Inside a container network this is usually an internal hostname, so it is a
 * runtime variable and deliberately not `NEXT_PUBLIC_`.
 * Falls back to the public URL, then to the local dev backend.
 */
export const API_URL = trimSlash(
  process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000",
);

/** Backend URL as the visitor's browser sees it (used only in links shown to people). */
export const PUBLIC_API_URL = trimSlash(process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000");

export const APP_URL = trimSlash(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000");

/**
 * This site's own public origin, for canonical links, sitemap and Open Graph (server-side only).
 * Set `SITE_URL` at runtime; `NEXT_PUBLIC_SITE_URL` is a build-time fallback.
 */
export const SITE_URL = trimSlash(
  process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3001",
);

/** How long (seconds) server-side backend reads may be served from cache. */
export const REVALIDATE_SECONDS = Number(process.env.CATALOG_REVALIDATE_SECONDS) || 300;

export interface Category {
  slug: string;
  label: string;
  /** Message key for the label in the visitor's interface language; `label` stays the English data value. */
  labelKey: string;
}

export const CATEGORIES: Category[] = [
  { slug: "monuments", label: "Monuments", labelKey: "home.categories.monuments" },
  { slug: "festivals", label: "Festivals", labelKey: "home.categories.festivals" },
  { slug: "deities", label: "Deities", labelKey: "home.categories.deities" },
  { slug: "persons", label: "People", labelKey: "home.categories.persons" },
  { slug: "guthis", label: "Guthis", labelKey: "home.categories.guthis" },
  { slug: "rituals", label: "Rituals", labelKey: "home.categories.rituals" },
  { slug: "places", label: "Places", labelKey: "home.categories.places" },
  { slug: "traditions", label: "Traditions", labelKey: "home.categories.traditions" },
  { slug: "iconography", label: "Iconography", labelKey: "home.categories.iconography" },
  { slug: "events", label: "Events", labelKey: "home.categories.events" },
  { slug: "objects", label: "Objects", labelKey: "home.categories.objects" },
  { slug: "manuscripts", label: "Manuscripts", labelKey: "home.categories.manuscripts" },
  { slug: "documents", label: "Documents", labelKey: "home.categories.documents" },
];

export function exploreHref(category?: string): string {
  return category ? `/explore?category=${encodeURIComponent(category)}` : "/explore";
}

export function exploreCountryHref(code: string, category?: string): string {
  const sp = new URLSearchParams();
  if (category) sp.set("category", category);
  sp.set("country", code.toUpperCase());
  return `/explore?${sp}`;
}
