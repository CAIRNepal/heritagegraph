/**
 * Maps the landing page's vocabulary (category slugs, free-text search) onto
 * routes that exist in this app. Every landing link goes through here so the
 * mapping lives in one place and can be tested without rendering anything.
 *
 * Category slugs come from the API's discovery endpoint; `kind` values are the
 * museum's HgCategory keys.
 */

const MUSEUM = '/heritage-museum';

const CATEGORY_KIND: Record<string, string> = {
  monuments: 'tangible',
  festivals: 'event',
  deities: 'conceptual',
  persons: 'actor',
  guthis: 'actor',
  rituals: 'conceptual',
};

export function landingCategoryHref(slug: string): string {
  const kind = CATEGORY_KIND[slug];
  return kind ? `${MUSEUM}?kind=${kind}` : MUSEUM;
}

export function landingSearchHref(query: string): string {
  const q = query.trim();
  if (!q) return MUSEUM;
  return `${MUSEUM}?${new URLSearchParams({ q }).toString()}`;
}
