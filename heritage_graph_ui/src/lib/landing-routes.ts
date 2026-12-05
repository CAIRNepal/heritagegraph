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

/** Landing categories in display order; slugs are the API's discovery resource keys. */
export const LANDING_CATEGORIES = [
  'monuments',
  'festivals',
  'deities',
  'persons',
  'guthis',
  'rituals',
] as const;

export type LandingCategory = (typeof LANDING_CATEGORIES)[number];

/**
 * The API's plural resource key to the singular registry segment used by the
 * record route `/records/[segment]/[pk]` (the `/resource/<segment>/<pk>` IRI).
 */
const RECORD_SEGMENT: Record<LandingCategory, string> = {
  monuments: 'monument',
  festivals: 'festival',
  deities: 'deity',
  persons: 'person',
  guthis: 'guthi',
  rituals: 'ritual',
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

/**
 * A featured record's page: the record route, or the museum if unknown.
 * `segment` is the record's own registry segment when the API gives it; a
 * category alone cannot say it (monuments hold structures and monuments).
 */
export function landingRecordHref(resource: string, id: string, segment?: string): string {
  const seg = segment && /^[a-z_]+$/.test(segment) ? segment : RECORD_SEGMENT[resource as LandingCategory];
  return seg ? `/records/${seg}/${encodeURIComponent(id)}` : MUSEUM;
}

/** The "View all" destination. */
export function landingViewAllHref(): string {
  return MUSEUM;
}
