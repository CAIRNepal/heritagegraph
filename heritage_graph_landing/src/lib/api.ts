import { API_URL } from "@/lib/config";

/** Typed client for the public, anonymous HeritageGraph API. Shared by all pages. */

export type CategoryKey =
  | "monuments"
  | "festivals"
  | "deities"
  | "persons"
  | "guthis"
  | "rituals";

export interface RecordRow {
  id: string;
  /** Same as the category key; also the `<resource>` segment of the record URL. */
  resource: CategoryKey;
  type: string;
  name: string;
  summary: string;
  location_hint: string;
  cultural_entity_id: string | null;
  status?: string;
  is_published?: boolean;
  has_media?: boolean;
}

export interface DiscoveryResponse {
  q: string;
  type: CategoryKey;
  counts: Record<CategoryKey, number>;
  results: RecordRow[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
  next: string | null;
  previous: string | null;
}

export interface FeaturedResponse {
  type: "" | CategoryKey;
  limit: number;
  results: RecordRow[];
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function getJson<T>(
  path: string,
  params?: Record<string, string | number | undefined>,
  signal?: AbortSignal,
): Promise<T> {
  const url = new URL(`${API_URL}/api/v1/cidoc/${path}`);
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }
  const res = await fetch(url, { headers: { Accept: "application/json" }, signal });
  if (!res.ok) throw new ApiError(`Request failed (${res.status})`, res.status);
  return (await res.json()) as T;
}

export function fetchDiscovery(
  p: { type: CategoryKey; q?: string; page?: number; page_size?: number },
  signal?: AbortSignal,
): Promise<DiscoveryResponse> {
  return getJson("discovery/", { page_size: 24, ...p }, signal);
}

export function fetchFeatured(
  p: { type?: CategoryKey; limit?: number } = {},
  signal?: AbortSignal,
): Promise<FeaturedResponse> {
  return getJson("featured/", p, signal);
}

export function fetchRecord<T = Record<string, unknown>>(
  resource: CategoryKey,
  id: string,
  signal?: AbortSignal,
): Promise<T> {
  return getJson(`${resource}/${encodeURIComponent(id)}/`, undefined, signal);
}

export interface RelatedRow {
  id: string;
  domain_key: string;
  name: string;
  summary: string;
  display_type: string;
}

export interface RelatedGroup {
  domain_key: string;
  display_type: string;
  count: number;
  page: number;
  page_size: number;
  has_more: boolean;
  results: RelatedRow[];
}

export interface RelatedResponse {
  domain: string;
  entity_id: string;
  page: number;
  page_size: number;
  group: string | null;
  total_related: number;
  groups: RelatedGroup[];
}

/** `domain` is the ontology key of the record being viewed (e.g. "deity"), not the category slug. */
export function fetchRelated(
  p: { domain: string; id: string; page?: number; page_size?: number; group?: string },
  signal?: AbortSignal,
): Promise<RelatedResponse> {
  return getJson("related/", p, signal);
}
