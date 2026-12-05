/**
 * Public, anonymous reads backing the home page's category grid and featured
 * records, from the public catalog. Goes through the shared API client like
 * every other call.
 */

import { apiFetchJson, apiUrl } from '@/lib/api-client';
import type { LandingCategory } from '@/lib/landing-routes';

export type CategoryCounts = Record<LandingCategory, number>;

export interface FeaturedRow {
  id: string;
  /** The category key (plural): the label and the fallback route. */
  resource: string;
  /** The record's own registry segment (`structure`, `deity`...), for its route. */
  segment?: string;
  type: string;
  name: string;
  summary: string;
  location_hint: string;
}

export type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; data: T };

const FEATURED_LIMIT = 6;

/** One card of the public catalog (`/api/v1/cidoc/public/records/`), as read here. */
interface PublicCard {
  id: string;
  /** Always `hg-<kind>-<pk>`, even when `id` is a Wikidata QID. */
  ref: string;
  category: string;
  kind: string;
  class_label: string;
  name: string;
  summary: string;
  type: string;
  location: string;
}

interface PublicList {
  counts?: CategoryCounts;
  results?: PublicCard[];
}

function toFeaturedRow(card: PublicCard): FeaturedRow {
  return {
    id: card.ref.slice(card.ref.lastIndexOf('-') + 1),
    resource: card.category,
    segment: card.kind,
    type: card.type || card.class_label,
    name: card.name,
    summary: card.summary,
    location_hint: card.location,
  };
}

/**
 * The public catalog, the one public record contract (docs/adr/0001): the
 * same endpoint, visibility rules and cache the landing site uses. It replaced
 * the older `discovery/` and `featured/` reads here.
 */
export async function fetchPublicRecords(options: {
  limit: number;
  sort?: 'name' | 'recent';
  hasImage?: boolean;
}): Promise<FeaturedRow[]> {
  const query = new URLSearchParams({ page_size: String(options.limit), sort: options.sort ?? 'name' });
  if (options.hasImage) query.set('has_image', '1');
  const body = await apiFetchJson<PublicList>(apiUrl(`/api/v1/cidoc/public/records/?${query}`));
  if (!Array.isArray(body.results)) throw new Error('public records response had no results');
  return body.results.map(toFeaturedRow);
}

export async function fetchCategoryCounts(): Promise<CategoryCounts> {
  const body = await apiFetchJson<PublicList>(apiUrl('/api/v1/cidoc/public/records/?page_size=1'));
  if (!body.counts) throw new Error('public records response had no counts');
  return body.counts;
}

export async function fetchFeaturedRecords(): Promise<FeaturedRow[]> {
  return fetchPublicRecords({ limit: FEATURED_LIMIT, hasImage: true });
}
