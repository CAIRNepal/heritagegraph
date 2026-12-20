import {
  type ApiFacets,
  type PeriodKey,
  CatalogNotFoundError,
  fetchCatalogList,
  fetchCatalogRecord,
  fetchCatalogSuggest,
  fetchCatalogVersions,
} from "@/lib/catalog-api";
import { toCard, toRecord, toVersion } from "@/lib/catalog-mapping";
import { CATEGORIES_IN_ORDER, isRecordId, type HeritageCategory } from "@/lib/heritage-record";
import type { BrowseFacets, BrowseResult, RecordSource } from "@/lib/record-source";

const MIN_QUERY = 2;
const MAX_CARDS = 12;

function counts(raw: Record<string, number>): Record<HeritageCategory, number> {
  return Object.fromEntries(CATEGORIES_IN_ORDER.map((c) => [c, raw[c] ?? 0])) as Record<
    HeritageCategory,
    number
  >;
}

function toFacets(raw: ApiFacets | undefined): BrowseFacets {
  return {
    place: (raw?.place ?? []).map((f) => ({ value: f.place, count: f.count })),
    type: (raw?.type ?? []).map((f) => ({ value: f.type, count: f.count })),
    // Only buckets that hold something are worth a link.
    period: (raw?.period ?? []).filter((f) => f.count > 0).map((f) => ({ value: f.period as PeriodKey, count: f.count })),
  };
}

/** The live implementation: every call goes to the backend's public catalog. */
export const apiRecordSource: RecordSource = {
  async get(id, version) {
    // Malformed ids and versions never reach the backend.
    if (!isRecordId(id)) return undefined;
    if (version !== undefined && !(Number.isInteger(version) && version > 0)) return undefined;
    try {
      return toRecord(await fetchCatalogRecord(id, version));
    } catch (e) {
      if (e instanceof CatalogNotFoundError) return undefined;
      throw e;
    }
  },

  async versions(id) {
    if (!isRecordId(id)) return [];
    try {
      return (await fetchCatalogVersions(id)).versions.map(toVersion);
    } catch (e) {
      if (e instanceof CatalogNotFoundError) return [];
      throw e;
    }
  },

  async list({ category, limit = 24, withImage } = {}) {
    const data = await fetchCatalogList({ category, hasImage: withImage, pageSize: limit });
    return data.results.map(toCard);
  },

  async search(query, { category, limit = 6 } = {}) {
    const q = query.trim();
    if (q.length < MIN_QUERY) return [];
    const data = await fetchCatalogSuggest({ q, category, limit });
    return data.results.map(toCard);
  },

  async browse({ category, q, page = 1, pageSize = 24, sort = "name", place, type, period, country } = {}): Promise<BrowseResult> {
    const data = await fetchCatalogList({
      category,
      q: q?.trim() || undefined,
      page,
      pageSize,
      sort,
      place,
      type,
      period,
      country,
      facets: true,
    });
    return {
      items: data.results.map(toCard),
      total: data.total,
      page: data.page,
      totalPages: data.total_pages,
      counts: counts(data.counts),
      facets: toFacets(data.facets),
      countries: Object.entries(data.countries ?? {})
        .map(([code, count]) => ({
          code,
          count,
          categories: (data.country_categories?.[code] ?? {}) as Partial<Record<HeritageCategory, number>>,
        }))
        .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)),
    };
  },

  async cards(ids) {
    const wanted = [...new Set(ids)].filter(isRecordId).slice(0, MAX_CARDS);
    const settled = await Promise.allSettled(wanted.map((id) => fetchCatalogRecord(id)));
    return settled.flatMap((s) => (s.status === "fulfilled" ? [toCard(s.value)] : []));
  },
};
