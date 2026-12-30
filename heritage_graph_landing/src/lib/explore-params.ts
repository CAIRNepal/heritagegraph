import {
  PERIOD_KEYS,
  RELATION_KEYS,
  collectionKeys,
  type CollectionKey,
  type PeriodKey,
  type RelationKey,
} from "./catalog-api";
import { isCountryCode } from "./countries";
import { isHeritageCategory, isRecordId, type HeritageCategory } from "./heritage-record";

export interface ExploreParams {
  category?: HeritageCategory;
  q: string;
  page: number;
  place?: string;
  type?: string;
  period?: PeriodKey;
  country?: string;
  within?: string;
  deity?: string;
  tradition?: string;
  festival?: string;
  /** The filters of the current category; see `COLLECTION_FILTERS`. */
  collection?: Partial<Record<CollectionKey, string>>;
  view?: "map";
  /** The area of the map being looked at: ``west,south,east,north``. */
  bbox?: string;
}

const MAX_Q = 80;
// Where kinds are merged the backend refuses windows deeper than 600 rows (25 pages of 24). A list
// of one kind has no such limit, so a larger page number is passed on and the backend decides.
export const MAX_PAGE = 25;
const PAGE_CEILING = 100_000;
const MAX_FACET = 100;
const BBOX = /^-?\d{1,3}(\.\d{1,8})?(,-?\d{1,3}(\.\d{1,8})?){3}$/;

function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

/** Untrusted URL query -> safe explore parameters. Anything malformed falls back to a default. */
export function parseExploreParams(raw: Record<string, string | string[] | undefined>): ExploreParams {
  const category = first(raw.category);
  const page = Number.parseInt(first(raw.page), 10);
  const parsed: ExploreParams = {
    category: isHeritageCategory(category) ? category : undefined,
    q: first(raw.q).trim().slice(0, MAX_Q),
    page: Number.isFinite(page) ? Math.min(Math.max(1, page), category ? PAGE_CEILING : MAX_PAGE) : 1,
    place: first(raw.place).trim().slice(0, MAX_FACET) || undefined,
    type: first(raw.type).trim().slice(0, MAX_FACET) || undefined,
    period: (PERIOD_KEYS as readonly string[]).includes(first(raw.period)) ? (first(raw.period) as PeriodKey) : undefined,
    country: isCountryCode(first(raw.country).trim()) ? first(raw.country).trim().toUpperCase() : undefined,
  };
  for (const key of RELATION_KEYS) {
    const ref = first(raw[key]).trim();
    if (isRecordId(ref)) parsed[key] = ref;
  }
  for (const key of collectionKeys(parsed.category)) {
    const value = first(raw[key]).trim().slice(0, 200);
    if (value) parsed.collection = { ...parsed.collection, [key]: value };
  }
  if (first(raw.view) === "map") {
    parsed.view = "map";
    if (BBOX.test(first(raw.bbox))) parsed.bbox = first(raw.bbox);
  }
  return parsed;
}

/** The relation filters that are on. */
export function relationFilters(p: ExploreParams): RelationKey[] {
  return RELATION_KEYS.filter((key) => p[key]);
}

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  "before-1000": "Before 1000",
  "1000-1500": "1000 to 1500",
  "1500-1768": "1500 to 1768",
  "1768-1950": "1768 to 1950",
  "after-1950": "After 1950",
};

/** Everything but the search words and the category cleared. */
export function clearedFilters(p: ExploreParams): ExploreParams {
  return { q: p.q, category: p.category, view: p.view, page: 1 };
}

export const PERIOD_LABEL_KEYS: Record<PeriodKey, string> = {
  "before-1000": "explore.periods.before-1000",
  "1000-1500": "explore.periods.1000-1500",
  "1500-1768": "explore.periods.1500-1768",
  "1768-1950": "explore.periods.1768-1950",
  "after-1950": "explore.periods.after-1950",
};

export function buildExploreHref(p: Partial<ExploreParams>): string {
  const sp = new URLSearchParams();
  if (p.q) sp.set("q", p.q);
  if (p.category) sp.set("category", p.category);
  if (p.place) sp.set("place", p.place);
  if (p.type) sp.set("type", p.type);
  if (p.period) sp.set("period", p.period);
  if (p.country) sp.set("country", p.country);
  for (const key of RELATION_KEYS) if (p[key]) sp.set(key, p[key]);
  // Only the current category's filters, so changing tab drops them.
  for (const key of collectionKeys(p.category)) if (p.collection?.[key]) sp.set(key, p.collection[key]);
  if (p.view) sp.set("view", p.view);
  if (p.view && p.bbox) sp.set("bbox", p.bbox);
  if (p.page && p.page > 1) sp.set("page", String(p.page));
  const qs = sp.toString();
  return qs ? `/explore?${qs}` : "/explore";
}
