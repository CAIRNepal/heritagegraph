import { PageLinks } from "@/components/PageLinks";
import Link from "next/link";
import type { Metadata } from "next";
import { Search, SlidersHorizontal } from "lucide-react";
import { ExploreFilters, activeFilterCount, filterGroups } from "@/components/explore/ExploreFilters";
import { Poster } from "@/components/imdb/Poster";
import { CatalogUnavailableError } from "@/lib/catalog-api";
import { HgIcon } from "@/components/hg-icon";
import { CATEGORY_ICON } from "@/lib/category-icons";
import { CATEGORIES } from "@/lib/config";
import { placeWithin } from "@/lib/countries";
import { isHeritageCategory, type HeritageCategory } from "@/lib/heritage-record";
import { buildExploreHref, clearedFilters, parseExploreParams, MAX_PAGE } from "@/lib/explore-params";
import type { BrowseResult } from "@/lib/record-source";
import { recordSource } from "@/lib/record-source-instance";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Explore | HeritageGraph",
  description: "Search and browse cultural heritage: monuments, festivals, deities, people, guthis and rituals.",
};

const PAGE_SIZE = 24;

interface ExplorePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ExplorePage({ searchParams }: ExplorePageProps) {
  const params = parseExploreParams(await searchParams);
  let result: BrowseResult | undefined;
  let unavailable = false;
  try {
    result = await recordSource.browse({
      category: params.category,
      q: params.q,
      page: params.page,
      pageSize: PAGE_SIZE,
      place: params.place,
      type: params.type,
      period: params.period,
      country: params.country,
    });
  } catch (e) {
    if (!(e instanceof CatalogUnavailableError)) throw e;
    console.error("[explore] catalog unavailable:", e.message);
    unavailable = true;
  }

  const allCount = result ? Object.values(result.counts).reduce((a, b) => a + b, 0) : undefined;
  const tabs = [
    { category: undefined as HeritageCategory | undefined, label: "All", count: allCount },
    ...CATEGORIES.filter((c) => isHeritageCategory(c.slug)).map((c) => ({
      category: c.slug as HeritageCategory,
      label: c.label,
      count: result?.counts[c.slug as HeritageCategory],
    })),
    // A category with nothing in it is a dead end; leave it out unless it is the current one.
  ].filter((t) => t.count !== 0 || t.category === params.category);

  const groups = result ? filterGroups(params, result) : [];
  const filterCount = activeFilterCount(params);
  // Paging returns to the top of the list, not of the page.
  const pageHref = (page: number) => `${buildExploreHref({ ...params, page })}#results`;
  const pages = result ? Math.min(result.totalPages, MAX_PAGE) : 1;
  const from = result ? (result.page - 1) * PAGE_SIZE + 1 : 0;
  const range = result && (
    <>
      <span className="font-medium text-foreground">
        {from.toLocaleString("en-US")} to {(from + result.items.length - 1).toLocaleString("en-US")}
      </span>{" "}
      of {result.total.toLocaleString("en-US")}
    </>
  );
  // The same type on every card says nothing; show it only where it tells cards apart.
  const mixedTypes = new Set(result?.items.map((r) => r.type)).size > 1;

  return (
    <section className="mx-auto max-w-7xl px-5 py-8 md:px-8 md:py-10">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:gap-12">
        <h1 className="text-display">Explore</h1>

        {/* A plain GET form: works without JavaScript and keeps the query in the URL. */}
        <form
          role="search"
          action="/explore"
          data-hero-search
          className="flex w-full max-w-2xl border border-outline bg-surface-low focus-within:border-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground"
        >
          {params.category && <input type="hidden" name="category" value={params.category} />}
          {params.place && <input type="hidden" name="place" value={params.place} />}
          {params.type && <input type="hidden" name="type" value={params.type} />}
          {params.period && <input type="hidden" name="period" value={params.period} />}
          {params.country && <input type="hidden" name="country" value={params.country} />}
          <label htmlFor="explore-q" className="sr-only">
            Search records
          </label>
          <input
            id="explore-q"
            name="q"
            defaultValue={params.q}
            placeholder="Search monuments, festivals, people…"
            className="min-w-0 flex-1 bg-transparent px-4 py-3 outline-none placeholder:text-muted-foreground"
          />
          <button type="submit" className="label-caps flex items-center gap-2 bg-primary-fill px-5 text-primary-fill-foreground">
            <Search className="size-4" aria-hidden /> <span className="sr-only sm:not-sr-only">Search</span>
          </button>
        </form>
      </div>

      <nav aria-label="Category" className="mt-6 border-b">
        <ul className="-mb-px flex flex-wrap gap-x-6">
          {tabs.map((t) => {
            const active = t.category === params.category;
            return (
              <li key={t.label}>
                <Link
                  href={buildExploreHref({ ...params, category: t.category, page: 1 })}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex h-11 items-center gap-2 border-b-2 text-sm md:h-12",
                    active ? "border-primary font-medium text-primary" : "border-transparent hover:border-foreground",
                  )}
                >
                  <HgIcon name={t.category ? CATEGORY_ICON[t.category] : "heritage-site"} size={18} />
                  {t.label}
                  {t.count !== undefined && (
                    <span className="tabular-nums text-muted-foreground">{t.count.toLocaleString("en-US")}</span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className={cn("mt-6", groups.length > 0 && "lg:grid lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-10")}>
        {groups.length > 0 && (
          <>
            <aside aria-label="Filters" className="hidden lg:block">
              <ExploreFilters params={params} groups={groups} />
            </aside>
            <details className="mb-4 border bg-surface-low lg:hidden">
              <summary className="flex h-11 cursor-pointer list-none items-center gap-2 px-4 text-sm font-medium [&::-webkit-details-marker]:hidden">
                <SlidersHorizontal className="size-4" aria-hidden />
                Filters
                {filterCount > 0 && <span className="text-muted-foreground">({filterCount} on)</span>}
                <span className="ml-auto truncate font-normal text-muted-foreground">
                  {groups.map((g) => g.title).join(", ")}
                </span>
              </summary>
              <div className="border-t p-4">
                <ExploreFilters params={params} groups={groups} />
              </div>
            </details>
          </>
        )}

        <div id="results" className="min-w-0 scroll-mt-16">
          {unavailable ? (
            <div role="alert" className="border border-error p-6">
              <p className="font-serif text-xl">The collection is temporarily unavailable.</p>
              <Link
                href={buildExploreHref(params)}
                className="label-caps mt-3 inline-block border px-4 py-2 hover:bg-surface-high"
              >
                Try again
              </Link>
            </div>
          ) : result && result.items.length === 0 ? (
            <div className="border bg-surface-low p-8 text-center">
              <p className="font-serif text-xl">No records found</p>
              <p className="mt-2 text-sm text-muted-foreground">
                Try a different spelling, a shorter search, or another category.
              </p>
              {filterCount > 0 && (
                <Link
                  href={buildExploreHref(clearedFilters(params))}
                  className="label-caps mt-4 inline-flex h-11 items-center border px-5 hover:border-foreground"
                >
                  Clear filters
                </Link>
              )}
            </div>
          ) : result ? (
            <>
              {/* Stays under the site header while the list scrolls, so paging is always in reach. */}
              <div className="sticky top-16 z-20 flex items-center justify-between gap-4 border-b bg-background py-2">
                <p className="min-w-0 text-sm text-muted-foreground tabular-nums" aria-live="polite">
                  {range}
                  <span className="max-sm:sr-only"> {result.total === 1 ? "record" : "records"}</span>
                  {params.q && ` for “${params.q}”`}
                </p>
                <PageLinks compact page={result.page} pages={pages} href={pageHref} />
              </div>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {result.items.map((r) => (
                  <li key={r.slug} className="border bg-surface-low">
                    <Link href={`/heritage/${r.slug}`} className="group flex h-full gap-4 p-3 hover:bg-surface-high">
                      <Poster name={r.name} image={r.image} category={r.category} className="size-20 shrink-0" />
                      <span className="min-w-0">
                        <span className="line-clamp-2 font-serif text-xl leading-6 break-words group-hover:underline">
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
                {result.totalPages > MAX_PAGE && (
                  <p className="max-w-prose text-sm text-muted-foreground">
                    Pages cover the first {(MAX_PAGE * PAGE_SIZE).toLocaleString("en-US")} records. Search or add a filter
                    to reach the others.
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
