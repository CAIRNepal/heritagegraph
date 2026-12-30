import { API_URL, REVALIDATE_SECONDS } from "@/lib/config";

/**
 * Typed client for the backend's public catalog (`/api/v1/cidoc/public/records/`).
 * Server-side only: the browser reaches data through this app's own route handlers.
 *
 * Failure model, which pages depend on:
 *   - 404 for a record  -> `CatalogNotFoundError` (render "not found")
 *   - anything else bad -> `CatalogUnavailableError` (render the error page; never "not found",
 *     so an outage cannot be mistaken for a missing record or get cached as one).
 */

export interface ApiImage {
  url: string;
  thumb_url: string;
  medium_url: string;
  file: string;
  description_url: string;
  license: string;
  license_url: string;
  artist: string;
  source: string;
  /** A photograph uploaded to HeritageGraph: url, thumb_url and medium_url are paths on the API host. */
  hosted?: boolean;
  media_id?: number;
  /** SHA-256 of the original file, so a cited version can prove which image it showed. */
  sha256?: string;
  caption?: string;
  alt?: string;
  width?: number | null;
  height?: number | null;
}

/** A photograph the record (or the cited version of it) showed until a curator withdrew it. */
export interface ApiWithdrawnMedia {
  media_id: number;
  withdrawn_at: string;
  reason: string;
}

/** One published state of a record; citations point at these. */
export interface ApiVersion {
  number: number;
  published_at: string;
  summary: string;
  photo_count: number;
}

/** The version a record payload shows, and the newest one. */
export interface ApiVersionInfo extends ApiVersion {
  latest: number;
  is_latest: boolean;
}

export interface ApiCard {
  id: string;
  wikidata_id: string | null;
  /** Always the local hg-<kind>-<pk> reference, even when id is a QID. */
  ref?: string;
  category: string;
  kind: string;
  class_label: string;
  name: string;
  name_ne: string;
  /** The name in the record's own language, when it differs from ``name``. */
  name_local?: string;
  name_local_lang?: string;
  /** Names by BCP-47 tag (ADR 0003); absent from backends older than the language registry. */
  labels?: Record<string, string>;
  /** The registered tag of the record's own text ("ota" for Ottoman Turkish); empty when not stated. */
  content_language?: string;
  summary: string;
  type: string;
  location: string;
  /** ISO 3166-1 alpha-2 code of the record's country; empty when not recorded. */
  country?: string;
  image: ApiImage | null;
  /** The alias or label that matched a suggestion, when it is not the record's own name. */
  matched_label?: string;
}

/**
 * One source behind a record. `status: "removed"` means the source was taken down: it is still
 * listed (with when and why) so the record's provenance trail stays visible, and it has no link.
 */
export interface ApiSource {
  kind: "registered" | "inline";
  id: string;
  name: string;
  citation: string;
  url: string;
  author: string;
  year: string;
  source_type: string;
  language: string;
  licence: string;
  status: "active" | "removed";
  removed_at: string | null;
  removal_reason: string;
}

/** A card with what it shares with the record that was asked about. */
export type ApiRelatedRecord = ApiCard & {
  because: { kind: "deity" | "festival" | "location" | "tradition"; id: string; name: string }[];
};

export interface ApiRelation {
  predicate: string;
  label: string;
  direction: "out" | "in";
  source_citation: string;
  /** Absent from backends older than identification types. */
  syncretic_type?: string;
  /** Outgoing dedications, invocations and traditions only. */
  target_linked?: number;
  /** Only where an accepted claim states a confidence or a registered source. */
  evidence?: {
    confidence: string;
    source: { name: string; citation: string; url: string; removed: boolean } | null;
  };
  target: {
    id: string;
    wikidata_id: string | null;
    name: string;
    category: string | null;
    class_label: string;
    /** The type the record holds, "" for none. */
    type?: string;
    image: ApiImage | null;
    linkable: boolean;
    /** The related record's own dating fact, e.g. date_label "Built", date "1702". */
    date?: string;
    date_label?: string;
  };
}

export interface ApiRelationGroup {
  predicate: string;
  direction: "out" | "in";
  label: string;
  total: number;
  type?: string;
  syncretic_type?: string;
  monuments?: number;
  /** The weakest confidence among what is counted, "" for certain or unstated. */
  confidence?: "" | "certain" | "likely" | "uncertain" | "speculative";
  monument_confidence?: "" | "certain" | "likely" | "uncertain" | "speculative";
}

/** One page of a record's relations (``…/records/<ref>/relations/``). */
export interface ApiRelationPage {
  id: string;
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  groups: ApiRelationGroup[];
  results: ApiRelation[];
}

/** A production, consecration, enshrinement or transfer of custody that concerns a record. */
export interface ApiEvent {
  type: string;
  label: string;
  name: string;
  /** Formatted for reading; empty when the event states no date. */
  date: string;
  date_earliest: string;
  date_latest: string;
  parts: { role: string; name: string; id: string; category: string | null }[];
  source_citation: string;
}

/** What another dataset states about a record, under that dataset's own licence. */
export interface ApiAlsoStated {
  source: string;
  institution: string;
  licence: string;
  licence_url: string;
  citation: string;
  facts: { label: string; value: string }[];
}

export interface ApiRecord extends ApiCard {
  labels: Record<string, string>;
  /** Published translations, `{field: {lang: text}}`. */
  translations?: Record<string, Record<string, string>>;
  paragraphs: string[];
  /** The narrative in each language that has a published translation, each paragraph tagged with its language. */
  paragraphs_by_language?: Record<string, { text: string; lang: string }[]>;
  facts: { label: string; value: string }[];
  coordinates: { lat: number; lng: number } | null;
  media: ApiImage[];
  relations: ApiRelation[];
  /** Absent from backends older than relation totals and dated events. */
  relation_groups?: ApiRelationGroup[];
  events?: ApiEvent[];
  events_total?: number;
  sources: ApiSource[];
  /** Absent from backends older than shared records. */
  also_stated?: ApiAlsoStated[];
  field_provenance: Record<string, string>;
  ontology: { class_label: string; class_iri: string; crm_label: string; crm_iri: string };
  external_ids: Record<string, string>;
  license: string;
  /** The licence of the record's data; absent from backends older than per-record licences. */
  licence?: { name: string; url: string } | null;
  access_tier: string;
  updated_at: string | null;
  canonical: boolean;
  /** Absent from backends older than version history. */
  withdrawn_media?: ApiWithdrawnMedia[];
  version?: ApiVersionInfo | null;
}

/** The record a relation filter names. */
export interface ApiAppliedFilter {
  id: string;
  name: string;
}

export interface ApiMapCluster {
  lat: number;
  lng: number;
  count: number;
  /** ``west,south,east,north`` that opens the cluster; absent or empty when it cannot open. */
  bbox?: string;
  /** Named when the cluster is one record, or records too close to separate. */
  records?: { id: string; name: string; category: string }[];
}

export interface ApiMap {
  bbox: [number, number, number, number] | null;
  /** ``west,south,east,north`` around every point, whatever area is shown. */
  extent?: string;
  /** The countries with points, most first, each with the area that opens it. */
  countries?: { code: string; mapped: number; bbox: string }[];
  clusters: ApiMapCluster[];
  mapped: number;
  not_mapped: number;
}

export interface ApiList {
  q: string;
  category: string;
  counts: Record<string, number>;
  /** Published records per ISO country code for the current query (ignores the country filter). */
  countries?: Record<string, number>;
  /** The same totals split by category: { NP: { monuments: 120 } }. */
  country_categories?: Record<string, Record<string, number>>;
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
  results: ApiCard[];
  /** Present when the request asked for `facets`. */
  facets?: ApiFacets;
  /** The records named by the relation filters in the request. */
  applied?: Partial<Record<RelationKey, ApiAppliedFilter>>;
  /** Present when the request asked for `map`. */
  map?: ApiMap;
}

export interface ApiFacets {
  kind: { kind: string; count: number }[];
  place: { place: string; count: number }[];
  type: { type: string; count: number }[];
  period: { period: string; count: number }[];
  type_tree?: { type: string; label: string; parent: string; count: number }[];
  /** The collection filters of the category asked for, each a list of `{[key]: value, count}`. */
  script?: ({ script: string } & { count: number })[];
  language?: ({ language: string } & { count: number })[];
  subject_area?: ({ subject_area: string } & { count: number })[];
  object_type?: ({ object_type: string } & { count: number })[];
  material?: ({ material: string } & { count: number })[];
  keeper?: ({ keeper: string } & { count: number })[];
  document_type?: ({ document_type: string } & { count: number })[];
  related?: Partial<Record<RelationKey, { id: string; name: string; count: number }[]>>;
}

/** Filters that name another record; each is also the query parameter. */
export const RELATION_KEYS = ["within", "deity", "tradition", "festival"] as const;
export type RelationKey = (typeof RELATION_KEYS)[number];

/**
 * Filters only one category has; each is also the query parameter. The backend answers 400 to a
 * parameter sent with any other category.
 */
export const COLLECTION_FILTERS = {
  objects: ["object_type", "material", "keeper"],
  manuscripts: ["script", "language", "subject_area"],
  documents: ["document_type", "language"],
} as const;
export type CollectionKey = (typeof COLLECTION_FILTERS)[keyof typeof COLLECTION_FILTERS][number];

export function collectionKeys(category: string | undefined): readonly CollectionKey[] {
  return COLLECTION_FILTERS[category as keyof typeof COLLECTION_FILTERS] ?? [];
}

export const PERIOD_KEYS = ["before-1000", "1000-1500", "1500-1768", "1768-1950", "after-1950"] as const;
export type PeriodKey = (typeof PERIOD_KEYS)[number];

export interface ListParams {
  category?: string;
  q?: string;
  hasImage?: boolean;
  sort?: "name" | "recent";
  page?: number;
  pageSize?: number;
  place?: string;
  type?: string;
  period?: PeriodKey;
  /** ISO 3166-1 alpha-2 country code. */
  country?: string;
  /** Ask for facet counts for this search. */
  facets?: boolean;
  within?: string;
  deity?: string;
  tradition?: string;
  festival?: string;
  /** Sent only with the category that has them. */
  collection?: Partial<Record<CollectionKey, string>>;
  /** Ask for the map points of this search, optionally inside ``bbox``. */
  map?: boolean;
  bbox?: string;
}

export class CatalogNotFoundError extends Error {
  constructor(what: string) {
    super(`Not found: ${what}`);
    this.name = "CatalogNotFoundError";
  }
}

export class CatalogUnavailableError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "CatalogUnavailableError";
  }
}

const TIMEOUT_MS = Number(process.env.CATALOG_TIMEOUT_MS) || 8000;
const RETRIES = 1;
const RELATED_TIMEOUT_MS = 2000;

const BASE = "/api/v1/cidoc/public/records/";
const SUGGEST = "/api/v1/cidoc/public/suggest/";

/**
 * When the backend is reached over the internal network (plain http), Django with
 * SECURE_SSL_REDIRECT would answer every request with a redirect to https. The backend trusts
 * X-Forwarded-Proto from the proxy tier, so an internal caller states that TLS was terminated
 * upstream. Only sent for API_INTERNAL_URL, never for a public URL.
 */
const INTERNAL_HEADERS: Record<string, string> = {
  ...(process.env.API_INTERNAL_URL ? { "X-Forwarded-Proto": "https" } : {}),
  /*
   * Every page this site renders reads the catalog from this one server, so to
   * the backend all of it is one IP. The shared server-only key gives those
   * reads their own throttle budget instead of the per-IP anonymous one a
   * single crawler could exhaust. Runtime, server-only: never NEXT_PUBLIC_.
   */
  ...(process.env.LANDING_SERVER_KEY
    ? { "X-HeritageGraph-Server-Key": process.env.LANDING_SERVER_KEY }
    : {}),
};

async function request<T>(
  path: string,
  params: URLSearchParams,
  what: string,
  { timeoutMs = TIMEOUT_MS, retries = RETRIES, revalidate = REVALIDATE_SECONDS } = {},
): Promise<T> {
  const query = params.toString();
  const url = `${API_URL}${path}${query ? `?${query}` : ""}`;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", ...INTERNAL_HEADERS },
        signal: AbortSignal.timeout(timeoutMs),
        next: { revalidate, tags: ["catalog"] },
      });
      if (res.status === 404) throw new CatalogNotFoundError(what);
      // 4xx other than 404 means we sent something wrong; retrying will not help.
      if (res.status >= 400 && res.status < 500) {
        throw new CatalogUnavailableError(`Catalog rejected the request (${res.status})`, res.status);
      }
      if (!res.ok) {
        lastError = new CatalogUnavailableError(`Catalog error (${res.status})`, res.status);
        // The backend says it is full: asking again at once only adds to that.
        if (res.status === 503 && res.headers.get("Retry-After")) break;
        continue;
      }
      return (await res.json()) as T;
    } catch (e) {
      if (e instanceof CatalogNotFoundError) throw e;
      if (e instanceof CatalogUnavailableError && e.status && e.status < 500) throw e;
      lastError = e;
    }
  }
  if (lastError instanceof CatalogUnavailableError) throw lastError;
  throw new CatalogUnavailableError(
    lastError instanceof Error ? `Catalog unreachable: ${lastError.message}` : "Catalog unreachable",
  );
}

export function fetchCatalogList(p: ListParams = {}): Promise<ApiList> {
  const params = new URLSearchParams();
  if (p.category) params.set("category", p.category);
  if (p.q) params.set("q", p.q);
  if (p.hasImage) params.set("has_image", "1");
  if (p.sort) params.set("sort", p.sort);
  if (p.page && p.page > 1) params.set("page", String(p.page));
  if (p.pageSize) params.set("page_size", String(p.pageSize));
  if (p.place) params.set("place", p.place);
  if (p.type) params.set("type", p.type);
  if (p.period) params.set("period", p.period);
  if (p.country) params.set("country", p.country);
  if (p.facets) params.set("facets", "1");
  for (const key of RELATION_KEYS) if (p[key]) params.set(key, p[key]);
  for (const key of collectionKeys(p.category)) if (p.collection?.[key]) params.set(key, p.collection[key]);
  if (p.map) params.set("map", "1");
  if (p.map && p.bbox) params.set("bbox", p.bbox);
  return request<ApiList>(BASE, params, "catalog list");
}

export interface ApiIdPage {
  ids: { id: string; category: string }[];
  next_cursor: string | null;
}

/** Ids of every published record, a few thousand at a time. A 404 means the backend predates it. */
export function fetchCatalogIds(cursor?: string): Promise<ApiIdPage> {
  const params = new URLSearchParams();
  if (cursor) params.set("cursor", cursor);
  return request<ApiIdPage>("/api/v1/cidoc/public/record-ids/", params, "catalog ids", { revalidate: 86_400 });
}

/**
 * Ranked name suggestions for the search box. A dedicated endpoint: it matches names only,
 * ranks prefix matches first and is cached by the backend, so it stays fast as the catalog grows.
 */
export function fetchCatalogSuggest(p: { q: string; category?: string; limit?: number }): Promise<{ results: ApiCard[] }> {
  const params = new URLSearchParams({ q: p.q });
  if (p.category) params.set("category", p.category);
  if (p.limit) params.set("limit", String(p.limit));
  return request<{ results: ApiCard[] }>(SUGGEST, params, "catalog suggestions");
}

export function fetchCatalogRecord(id: string, version?: number): Promise<ApiRecord> {
  const path = version
    ? `${BASE}${encodeURIComponent(id)}/versions/${version}/`
    : `${BASE}${encodeURIComponent(id)}/`;
  return request<ApiRecord>(path, new URLSearchParams(), version ? `${id} version ${version}` : id);
}

/** Records sharing a deity, festival, place or tradition with this one. */
export function fetchCatalogRelated(id: string): Promise<{ id: string; results: ApiRelatedRecord[] }> {
  return request<{ id: string; results: ApiRelatedRecord[] }>(
    `${BASE}${encodeURIComponent(id)}/related/`,
    new URLSearchParams(),
    `${id} related`,
    // An extra of the page: it must not hold the record back.
    { timeoutMs: RELATED_TIMEOUT_MS, retries: 0 },
  );
}

/** Every published version of a record, newest first. */
export function fetchCatalogVersions(id: string): Promise<{ id: string; versions: ApiVersion[] }> {
  return request<{ id: string; versions: ApiVersion[] }>(
    `${BASE}${encodeURIComponent(id)}/versions/`,
    new URLSearchParams(),
    `${id} versions`,
  );
}

export async function fetchCatalogRelations(
  id: string,
  params: {
    predicate: string;
    direction: string;
    page: number;
    pageSize: number;
    type?: string;
    syncreticType?: string;
  },
): Promise<ApiRelationPage> {
  const sp = new URLSearchParams({
    predicate: params.predicate,
    direction: params.direction,
    page: String(params.page),
    page_size: String(params.pageSize),
  });
  if (params.type) sp.set("type", params.type);
  if (params.syncreticType) sp.set("syncretic_type", params.syncreticType);
  return request<ApiRelationPage>(`${BASE}${encodeURIComponent(id)}/relations/`, sp, id);
}
