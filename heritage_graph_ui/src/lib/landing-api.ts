/**
 * Public, anonymous reads backing the landing page's category grid and
 * featured records. Goes through the shared API client like every other call.
 */

import { apiFetchJson, apiUrl } from '@/lib/api-client';
import type { LandingCategory } from '@/lib/landing-routes';

export type CategoryCounts = Record<LandingCategory, number>;

export interface FeaturedRow {
  id: string;
  /** The category key (plural), which `landingRecordHref` maps to a record route. */
  resource: string;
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

export async function fetchCategoryCounts(): Promise<CategoryCounts> {
  const query = new URLSearchParams({ type: 'monuments', page_size: '1' });
  const body = await apiFetchJson<{ counts?: CategoryCounts }>(
    apiUrl(`/api/v1/cidoc/discovery/?${query}`),
  );
  if (!body.counts) throw new Error('discovery response had no counts');
  return body.counts;
}

export async function fetchFeaturedRecords(): Promise<FeaturedRow[]> {
  const body = await apiFetchJson<{ results?: FeaturedRow[] }>(
    apiUrl(`/api/v1/cidoc/featured/?limit=${FEATURED_LIMIT}`),
  );
  if (!Array.isArray(body.results)) throw new Error('featured response had no results');
  return body.results;
}
