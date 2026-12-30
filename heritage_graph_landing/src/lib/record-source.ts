import type { ApiAppliedFilter, ApiMap, CollectionKey, PeriodKey, RelationKey } from "./catalog-api";
import type { HeritageCategory, HeritageRecord, MediaItem, RecordCard, RecordVersion } from "./heritage-record";

export interface ListOptions {
  category?: HeritageCategory;
  limit?: number;
  /** Only records that have a credited image (for image-led rails). */
  withImage?: boolean;
}

export interface BrowseParams {
  category?: HeritageCategory;
  q?: string;
  page?: number;
  pageSize?: number;
  sort?: "name" | "recent";
  place?: string;
  type?: string;
  period?: PeriodKey;
  /** ISO 3166-1 alpha-2 country code. */
  country?: string;
  within?: string;
  deity?: string;
  tradition?: string;
  festival?: string;
  collection?: Partial<Record<CollectionKey, string>>;
  map?: boolean;
  bbox?: string;
  /** Ask for facet counts too. They cost more and have their own request budget. */
  facets?: boolean;
}

export interface BrowseResult {
  items: RecordCard[];
  total: number;
  page: number;
  totalPages: number;
  /** Result count per category for the current query, for the category tabs. */
  counts: Record<HeritageCategory, number>;
  /** Facet counts for the current search: place, type and period. */
  facets: BrowseFacets;
  /** Records per country code for the current query, largest first. */
  countries: CountryTotal[];
  /** The records named by the relation filters. */
  applied?: Partial<Record<RelationKey, ApiAppliedFilter>>;
  map?: ApiMap;
}

export interface CountryTotal {
  code: string;
  count: number;
  /** Records of this country per category; categories with none are absent. */
  categories: Partial<Record<HeritageCategory, number>>;
}

export interface BrowseFacets {
  place: { value: string; count: number }[];
  type: { value: string; count: number }[];
  period: { value: PeriodKey; count: number }[];
  /** Structure classes, parents before children, a parent counting its children. */
  typeTree?: { value: string; label: string; parent: string; count: number }[];
  collection?: Partial<Record<CollectionKey, { value: string; count: number }[]>>;
  /** How many record kinds hold results; absent without facets. */
  kinds?: number;
  related?: Partial<Record<RelationKey, { value: string; name: string; count: number }[]>>;
}

/**
 * Where heritage records come from. Components depend on this interface only.
 *
 * Contract: `get` resolves to `undefined` only when the record does not exist.
 * Any other failure (backend down, timeout) rejects, so callers can show an error
 * state instead of a false "not found".
 */
/** A record at a place, with what a small row shows of it. */
export interface NearbyRecord {
  slug: string;
  name: string;
  type: string;
  category?: HeritageCategory;
  image?: MediaItem;
}

export type SharedKind = "deity" | "festival" | "location" | "tradition";

/** A card with the records it shares with the one being read. */
export type RelatedRecord = RecordCard & { because: { kind: SharedKind; slug: string; name: string }[] };

export interface RecordSource {
  /** Records sharing a deity, festival, place or tradition, most shared first. */
  relatedBecause(id: string): Promise<RelatedRecord[]>;
  /** With `version`, the record as published in that version (undefined when it does not exist). */
  get(id: string, version?: number): Promise<HeritageRecord | undefined>;
  /** Published versions, newest first; empty when the record has none or does not exist. */
  versions(id: string): Promise<RecordVersion[]>;
  /** Stable order (by name), never by score. */
  list(options?: ListOptions): Promise<RecordCard[]>;
  /** Empty for queries under two characters. */
  search(query: string, options?: { category?: HeritageCategory; limit?: number }): Promise<RecordCard[]>;
  browse(params?: BrowseParams): Promise<BrowseResult>;
  /** Records that the place with this id is recorded as holding, newest link first. */
  atPlace(placeId: string, options?: { exclude?: string; limit?: number }): Promise<NearbyRecord[]>;
  /** Cards for the given ids; unknown ids are dropped. */
  cards(ids: string[]): Promise<RecordCard[]>;
}
