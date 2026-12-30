import { PageLinks } from "@/components/PageLinks";
import Link from "next/link";
import type { Metadata } from "next";
import { Fragment } from "react";
import { List, Search, SlidersHorizontal } from "lucide-react";
import { ExploreMap } from "@/components/explore/ExploreMap";
import { FilterChips } from "@/components/explore/FilterChips";
import { ExploreFilters, activeFilterCount, filterGroups } from "@/components/explore/ExploreFilters";
import { N } from "@/components/N";
import { T } from "@/components/T";
import { ExploreSearchField, Labelled } from "./explore-labels";
import { Poster } from "@/components/imdb/Poster";
import { CatalogUnavailableError } from "@/lib/catalog-api";
import { HgIcon } from "@/components/hg-icon";
import { CATEGORY_ICON } from "@/lib/category-icons";
import { CATEGORIES } from "@/lib/config";
import { placeWithin } from "@/lib/countries";
import { isHeritageCategory, type HeritageCategory } from "@/lib/heritage-record";
import { RELATION_KEYS, collectionKeys } from "@/lib/catalog-api";
import { buildExploreHref, clearedFilters, parseExploreParams, relationFilters, MAX_PAGE } from "@/lib/explore-params";
import type { BrowseResult } from "@/lib/record-source";
import { recordSource } from "@/lib/record-source-instance";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Explore | HeritageGraph",
  description: "Search and browse cultural heritage: monuments, festivals, deities, people, guthis, rituals, places, traditions, objects, manuscripts and documents.",
};

const PAGE_SIZE = 24;

interface ExplorePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ExplorePage({ searchParams }: ExplorePageProps) {
  const params = parseExploreParams(await searchParams);
  let result: BrowseResult | undefined;
  let unavailable = false;
  let badFilter = false;
  // Set when the facet budget was spent and the list is shown without filters or map.
  let limited = false;
  let onMap = params.view === "map";
  // The area the map shows: the one asked for, or the largest country's when the
  // results lie in more than one, as the whole of them is mostly empty sea and land.
  let area = params.bbox;
  try {
    const query = {
      category: params.category,
      q: params.q,
      page: params.page,
      // The map shows every match; the list of cards is not needed with it.
      pageSize: onMap ? 1 : PAGE_SIZE,
      map: onMap,
      bbox: params.bbox,
      within: params.within,
      deity: params.deity,
      tradition: params.tradition,
      festival: params.festival,
      place: params.place,
      type: params.type,
      period: params.period,
      country: params.country,
      collection: params.collection,
      facets: true,
    };
    try {
      try {
        result = await recordSource.browse(query);
      } catch (e) {
        // Only a list of one kind is numbered past the window; show the last page every list has.
        if (!(e instanceof CatalogUnavailableError && e.status === 400 && params.page > MAX_PAGE)) throw e;
        params.page = query.page = MAX_PAGE;
        result = await recordSource.browse(query);
      }
      const countries = result.map?.countries ?? [];
      if (onMap && !area && countries.length > 1) {
        area = countries[0].bbox;
        result = await recordSource.browse({ ...query, bbox: area });
      }
    } catch (e) {
      // Over its facet budget (429) or too busy for facets (503): a list still comes.
      if (!(e instanceof CatalogUnavailableError && (e.status === 429 || e.status === 503))) throw e;
      result = await recordSource.browse({ ...query, facets: false, map: false, bbox: undefined, pageSize: PAGE_SIZE });
      limited = true;
      onMap = false;
    }
  } catch (e) {
    if (!(e instanceof CatalogUnavailableError)) throw e;
    // The catalog refuses a filter that names no published record.
    badFilter = e.status === 400 && relationFilters(params).length > 0;
    if (!badFilter) console.error("[explore] catalog unavailable:", e.message);
    unavailable = !badFilter;
  }

  const allCount = result ? Object.values(result.counts).reduce((a, b) => a + b, 0) : undefined;
  const tabs = [
    { category: undefined as HeritageCategory | undefined, labelKey: "explore.tabs.all", count: allCount },
    ...CATEGORIES.filter((c) => isHeritageCategory(c.slug)).map((c) => ({
      category: c.slug as HeritageCategory,
      labelKey: `explore.categories.${c.slug}`,
      count: result?.counts[c.slug as HeritageCategory],
    })),
    // A category with nothing in it is a dead end; leave it out unless it is the current one.
  ].filter((t) => t.count !== 0 || t.category === params.category);

  const groups = result ? filterGroups(params, result) : [];
  const filterCount = activeFilterCount(params);
  // Paging returns to the top of the list, not of the page.
  const pageHref = (page: number) => `${buildExploreHref({ ...params, page })}#results`;
  // Pages past the window exist only for a list of one kind.
  const reachesAll = result && (result.page > MAX_PAGE || (Boolean(params.category) && result.facets.kinds === 1));
  const pages = result ? (reachesAll ? result.totalPages : Math.min(result.totalPages, MAX_PAGE)) : 1;
  const from = result ? (result.page - 1) * PAGE_SIZE + 1 : 0;
  const range = result && (
    <>
      <span className="font-medium text-foreground">
        <N value={from} /> <T k="explore.results.to" /> <N value={from + result.items.length - 1} />
      </span>{" "}
      <T k="explore.results.of" /> <N value={result.total} />
    </>
  );
  // The same type on every card says nothing; show it only where it tells cards apart.
  const mixedTypes = new Set(result?.items.map((r) => r.type)).size > 1;

  return (
    <section className="hg-iast mx-auto max-w-7xl px-5 py-8 md:px-8 md:py-10">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:gap-12">
        <h1 className="text-display">
          <T k="explore.title" />
        </h1>

        {/* A plain GET form: works without JavaScript and keeps the query in the URL. */}
        <form
          role="search"
          action="/explore"
          data-hero-search
          className="flex w-full max-w-2xl border border-outline bg-surface-low focus-within:border-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground"
        >
          <ExploreSearchField defaultValue={params.q}>
          {params.category && <input type="hidden" name="category" value={params.category} />}
          {params.place && <input type="hidden" name="place" value={params.place} />}
          {params.type && <input type="hidden" name="type" value={params.type} />}
          {params.period && <input type="hidden" name="period" value={params.period} />}
          {params.country && <input type="hidden" name="country" value={params.country} />}
          {RELATION_KEYS.map((key) => params[key] && <input key={key} type="hidden" name={key} value={params[key]} />)}
          {collectionKeys(params.category).map(
            (key) => params.collection?.[key] && <input key={key} type="hidden" name={key} value={params.collection[key]} />,
          )}
          {params.view && <input type="hidden" name="view" value={params.view} />}
          </ExploreSearchField>
          <button type="submit" className="label-caps flex items-center gap-2 bg-primary-fill px-5 text-primary-fill-foreground">
            <Search className="size-4" aria-hidden /> <span className="sr-only sm:not-sr-only">
              <T k="explore.search.button" />
            </span>
          </button>
        </form>
      </div>

      <Labelled as="nav" labelKey="explore.nav.category" className="mt-6 border-b">
        <ul className="-mb-px flex flex-wrap gap-x-6">
          {tabs.map((t) => {
            const active = t.category === params.category;
            return (
              <li key={t.labelKey}>
                <Link
                  href={buildExploreHref({ ...params, category: t.category, page: 1, bbox: undefined })}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-11 items-center gap-2 border-b-2 text-sm md:h-12",
                    active ? "border-primary font-medium text-primary" : "border-transparent hover:border-foreground",
                  )}
                >
                  <HgIcon name={t.category ? CATEGORY_ICON[t.category] : "heritage-site"} size={18} />
                  <T k={t.labelKey} />
                  {t.count !== undefined && (
                    <span className="tabular-nums text-muted-foreground">
                      <N value={t.count} />
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </Labelled>

      {(filterCount > 0 || result) && (
        <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
          {/* With nothing found, the chips are offered inside the empty state instead. */}
          {result?.total !== 0 && <FilterChips params={params} result={result} />}
          <Labelled as="nav" labelKey="explore.views.label" className="ml-auto flex border">
            {([undefined, "map"] as const).map((view) => (
              <Link
                key={view ?? "list"}
                href={buildExploreHref({ ...params, view, page: 1, bbox: undefined })}
                aria-current={params.view === view ? "page" : undefined}
                className={cn(
                  "flex h-11 items-center gap-2 px-4 text-sm lg:h-9",
                  params.view === view ? "bg-primary-fill text-primary-fill-foreground" : "hover:bg-surface-high",
                )}
              >
                {view ? <HgIcon name="map" size={16} /> : <List className="size-4" aria-hidden />}
                <T k={view ? "explore.views.map" : "explore.views.list"} />
              </Link>
            ))}
          </Labelled>
        </div>
      )}

      <div className={cn("mt-4", groups.length > 0 && "lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10")}>
        {groups.length > 0 && (
          <>
            <Labelled as="aside" labelKey="explore.filters.heading" className="hidden lg:block">
              <ExploreFilters params={params} groups={groups} />
            </Labelled>
            <details className="mb-4 border bg-surface-low lg:hidden">
              <summary className="flex h-11 cursor-pointer list-none items-center gap-2 px-4 text-sm font-medium [&::-webkit-details-marker]:hidden">
                <SlidersHorizontal className="size-4" aria-hidden />
                <T k="explore.filters.heading" />
                {filterCount > 0 && (
                  <span className="shrink-0 whitespace-nowrap text-muted-foreground">
                    <T k="explore.filters.on" values={{ count: filterCount }} />
                  </span>
                )}
                <span className="ml-auto truncate font-normal text-muted-foreground">
                  {groups.map((g, i) => (
                    <Fragment key={g.key}>
                      {i > 0 && ", "}
                      <T k={`explore.facets.${g.key}`} />
                    </Fragment>
                  ))}
                </span>
              </summary>
              <div className="border-t p-4">
                <ExploreFilters params={params} groups={groups} />
              </div>
            </details>
          </>
        )}

        <div
          id="results"
          tabIndex={-1}
          className="min-w-0 scroll-mt-16 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground"
        >
          {limited && (
            <p role="status" className="mb-3 flex items-center gap-2 border bg-surface-low p-3 text-sm">
              <HgIcon name="map" size={16} />
              <T k="explore.limited" />
            </p>
          )}
          {badFilter ? (
            <div role="alert" className="border bg-surface-low p-8 text-center">
              <p className="font-serif text-xl">
                <T k="explore.badFilter.title" />
              </p>
              <p className="mt-2 text-sm text-muted-foreground">
                <T k="explore.badFilter.hint" />
              </p>
              <Link
                href={buildExploreHref(clearedFilters(params))}
                className="label-caps mt-4 inline-flex h-11 items-center border px-5 hover:border-foreground"
              >
                <T k="explore.empty.clear" />
              </Link>
            </div>
          ) : unavailable ? (
            <div role="alert" className="border border-error p-6">
              <p className="font-serif text-xl">
                <T k="explore.unavailable.message" />
              </p>
              <Link
                href={buildExploreHref(params)}
                className="label-caps mt-3 inline-block border px-4 py-2 hover:bg-surface-high"
              >
                <T k="explore.unavailable.retry" />
              </Link>
            </div>
          ) : result && result.total === 0 ? (
            <div className="border bg-surface-low p-8 text-center">
              <p className="font-serif text-xl">
                <T k="explore.empty.title" />
              </p>
              {(params.q || filterCount === 0) && (
                <p className="mt-2 text-sm text-muted-foreground">
                  <T k="explore.empty.hint" />
                </p>
              )}
              {filterCount > 0 && (
                <div className="mt-4 flex flex-col items-center gap-2">
                  <p className="text-sm">
                    <T k="explore.empty.filtered" />
                  </p>
                  <FilterChips params={params} result={result} />
                </div>
              )}
              {filterCount > 0 && (
                <Link
                  href={buildExploreHref(clearedFilters(params))}
                  className="label-caps mt-4 inline-flex h-11 items-center border px-5 hover:border-foreground"
                >
                  <T k="explore.empty.clear" />
                </Link>
              )}
            </div>
          ) : result && onMap ? (
            result.map ? (
              <ExploreMap
                map={result.map}
                narrowed={Boolean(params.bbox)}
                area={area}
                listHref={`${buildExploreHref({ ...params, view: undefined, page: 1 })}#results`}
                areaHref={(bbox) => `${buildExploreHref({ ...params, bbox })}#results`}
              />
            ) : null
          ) : result ? (
            <>
              {/* Stays under the site header while the list scrolls, so paging is always in reach. */}
              <div className="sticky top-16 z-20 flex items-center justify-between gap-4 border-b bg-background py-2">
                <p className="min-w-0 text-sm text-muted-foreground tabular-nums" aria-live="polite">
                  {range}
                  <span className="max-sm:sr-only">
                    {" "}
                    <T k="explore.results.noun" values={{ count: result.total }} />
                  </span>
                  {params.q && (
                    <>
                      {" "}
                      <T k="explore.results.forQuery" values={{ q: params.q }} />
                    </>
                  )}
                </p>
                <PageLinks compact page={result.page} pages={pages} href={pageHref} />
              </div>
              <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {result.items.map((r) => (
                  <li key={r.slug} className="min-w-0 border bg-surface-low">
                    <Link href={`/heritage/${r.slug}`} className="group flex h-full gap-4 p-3 hover:bg-surface-high">
                      <Poster name={r.name} image={r.image} category={r.category} className="size-20 shrink-0" />
                      <span className="min-w-0">
                        <span className="line-clamp-2 font-serif text-xl leading-6 [overflow-wrap:anywhere] group-hover:underline">
                          {r.name}
                        </span>
                        {mixedTypes && <span className="mt-1 block text-sm">{r.type}</span>}
                        {r.location && (
                          <span className="mt-1 block text-sm text-muted-foreground">
                            {placeWithin(r.location, params.country)}
                          </span>
                        )}
                        {r.summary && (
                          <span className="mt-1 line-clamp-2 text-sm text-muted-foreground">{r.summary}</span>
                        )}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>

              <div className="mt-8 flex flex-col gap-3">
                <PageLinks page={result.page} pages={pages} href={pageHref} />
                {result.totalPages > pages && (
                  <p className="max-w-prose text-sm text-muted-foreground">
                    <T k="explore.results.capped" values={{ count: MAX_PAGE * PAGE_SIZE }} />
                  </p>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}
