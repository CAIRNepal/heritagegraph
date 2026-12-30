import {
  type ApiFacets,
  type CollectionKey,
  COLLECTION_FILTERS,
  type PeriodKey,
  CatalogNotFoundError,
  fetchCatalogList,
  fetchCatalogRecord,
  fetchCatalogRelated,
  fetchCatalogRelations,
  fetchCatalogSuggest,
  fetchCatalogVersions,
} from "@/lib/catalog-api";
import { toCard, toRecord, toRelated, toRelation, toVersion } from "@/lib/catalog-mapping";
import { CATEGORIES_IN_ORDER, isRecordId, LOCATION_PREDICATES, type HeritageCategory } from "@/lib/heritage-record";
import type { BrowseFacets, BrowseResult, NearbyRecord, RecordSource } from "@/lib/record-source";

const MIN_QUERY = 2;
const MAX_CARDS = 12;

function counts(raw: Record<string, number>): Record<HeritageCategory, number> {
  return Object.fromEntries(CATEGORIES_IN_ORDER.map((c) => [c, raw[c] ?? 0])) as Record<
    HeritageCategory,
    number
  >;
}

function toFacets(raw: ApiFacets | undefined): BrowseFacets {
  const tree = raw?.type_tree?.map(({ type, ...t }) => ({ value: type, ...t }));
  const related = raw?.related
    ? Object.fromEntries(
        Object.entries(raw.related).map(([key, rows]) => [
          key,
          rows.map(({ id, ...row }) => ({ value: id, ...row })),
        ]),
      )
    : undefined;
  const collection: NonNullable<BrowseFacets["collection"]> = {};
  for (const key of new Set<CollectionKey>(Object.values(COLLECTION_FILTERS).flat())) {
    const rows = raw?.[key] as ({ count: number } & Partial<Record<CollectionKey, string>>)[] | undefined;
    if (rows) collection[key] = rows.map((r) => ({ value: r[key]!, count: r.count }));
  }
  return {
    ...(Object.keys(collection).length ? { collection } : {}),
    ...(raw?.kind ? { kinds: raw.kind.filter((k) => k.count > 0).length } : {}),
    ...(tree ? { typeTree: tree } : {}),
    ...(related ? { related } : {}),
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

  async relatedBecause(id) {
    if (!isRecordId(id)) return [];
    try {
      return (await fetchCatalogRelated(id)).results.map(toRelated);
    } catch (e) {
      // A backend without the route answers 404, and so does a record that is gone.
      if (e instanceof CatalogNotFoundError) return [];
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

  async browse({ category, q, page = 1, pageSize = 24, sort = "name", ...filters } = {}): Promise<BrowseResult> {
    const data = await fetchCatalogList({
      category,
      q: q?.trim() || undefined,
      page,
      pageSize,
      sort,
      ...filters,
    });
    return {
      items: data.results.map(toCard),
      total: data.total,
      page: data.page,
      totalPages: data.total_pages,
      counts: counts(data.counts),
      facets: toFacets(data.facets),
      applied: data.applied,
      map: data.map,
      countries: Object.entries(data.countries ?? {})
        .map(([code, count]) => ({
          code,
          count,
          categories: (data.country_categories?.[code] ?? {}) as Partial<Record<HeritageCategory, number>>,
        }))
        .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)),
    };
  },

  async atPlace(placeId, { exclude, limit = 4 } = {}) {
    if (!isRecordId(placeId)) return [];
    try {
      const data = await fetchCatalogRelations(placeId, { predicate: "", direction: "in", page: 1, pageSize: 48 });
      const found = new Map<string, NearbyRecord>();
      for (const r of data.results.map(toRelation)) {
        const { slug, name, classLabel, category, image } = r.target;
        if (!LOCATION_PREDICATES.has(r.predicate) || !slug || slug === exclude) continue;
        found.set(slug, { slug, name, type: classLabel, category, image });
      }
      return [...found.values()].slice(0, limit);
    } catch (e) {
      if (e instanceof CatalogNotFoundError) return [];
      throw e;
    }
  },

  async cards(ids) {
    const wanted = [...new Set(ids)].filter(isRecordId).slice(0, MAX_CARDS);
    const settled = await Promise.allSettled(wanted.map((id) => fetchCatalogRecord(id)));
    return settled.flatMap((s) => (s.status === "fulfilled" ? [toCard(s.value)] : []));
  },
};
