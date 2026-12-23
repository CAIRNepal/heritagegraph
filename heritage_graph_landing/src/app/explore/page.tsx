import { N } from "@/components/N";
import Link from "next/link";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Search } from "lucide-react";
import { T } from "@/components/T";
import { Labelled, ExploreSearchField } from "./explore-labels";
import { Poster } from "@/components/imdb/Poster";
import { CatalogUnavailableError } from "@/lib/catalog-api";
import { HgIcon } from "@/components/hg-icon";
import { CATEGORY_ICON } from "@/lib/category-icons";
import { CATEGORIES } from "@/lib/config";
import { countryName } from "@/lib/countries";
import { isHeritageCategory, type HeritageCategory } from "@/lib/heritage-record";
import { PERIOD_LABEL_KEYS, buildExploreHref, parseExploreParams } from "@/lib/explore-params";
import type { BrowseResult } from "@/lib/record-source";
import { recordSource } from "@/lib/record-source-instance";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Explore | HeritageGraph",
  description: "Search and browse cultural heritage: monuments, festivals, deities, people, guthis and rituals.",
};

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

  const tab = (category: HeritageCategory | undefined, label: ReactNode, key: string, count?: number) => {
    const active = category === params.category;
    return (
      <li key={key}>
        <Link
          href={buildExploreHref({ ...params, category, page: 1 })}
          aria-current={active ? "page" : undefined}
          className={cn(
            "label-caps block border px-4 py-2",
            active ? "border-primary bg-primary-fill text-primary-fill-foreground" : "bg-surface-low hover:bg-surface-high",
          )}
        >
          <span className="inline-flex items-center gap-2">
            <HgIcon name={category ? CATEGORY_ICON[category] : "heritage-site"} size={18} />
            {label}
            {count !== undefined && <span className="tabular-nums opacity-70"><N value={count} /></span>}
          </span>
        </Link>
      </li>
    );
  };

  const allCount = result ? Object.values(result.counts).reduce((a, b) => a + b, 0) : undefined;

  return (
    <section className="mx-auto max-w-7xl px-5 py-12 md:px-8 md:py-16">
      <h1 className="text-display">
        <T k="explore.title" />
      </h1>

      {/* A plain GET form: works without JavaScript and keeps the query in the URL. */}
      <form role="search" action="/explore" className="mt-8 flex max-w-2xl border border-outline bg-surface-low focus-within:border-foreground focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground">
        <ExploreSearchField defaultValue={params.q}>
        {params.category && <input type="hidden" name="category" value={params.category} />}
        {params.place && <input type="hidden" name="place" value={params.place} />}
        {params.type && <input type="hidden" name="type" value={params.type} />}
        {params.period && <input type="hidden" name="period" value={params.period} />}
        {params.country && <input type="hidden" name="country" value={params.country} />}
        </ExploreSearchField>
        <button type="submit" className="label-caps flex items-center gap-2 bg-primary-fill px-5 text-primary-fill-foreground">
          <Search className="size-4" aria-hidden /> <T k="explore.search.button" />
        </button>
      </form>

      <Labelled as="nav" labelKey="explore.nav.category" className="mt-8">
        <ul className="flex flex-wrap gap-2">
          {tab(undefined, <T k="explore.tabs.all" />, "all", allCount)}
          {CATEGORIES.filter((c) => isHeritageCategory(c.slug)).map((c) =>
            tab(c.slug as HeritageCategory, <T k={`explore.categories.${c.slug}`} />, c.slug, result?.counts[c.slug as HeritageCategory]),
          )}
        </ul>
      </Labelled>

      {result && (result.countries.length > 0 || params.country) && (
        <Labelled as="nav" labelKey="explore.nav.country" className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <span className="label-caps text-muted-foreground">
            <T k="explore.country.heading" />
          </span>
          <ul className="flex flex-wrap gap-2">
            {[{ code: undefined as string | undefined, label: <T k="explore.country.all" /> as ReactNode, count: undefined as number | undefined }, ...result.countries.map((c) => ({ code: c.code, label: countryName(c.code) as ReactNode, count: c.count }))].map(
              ({ code, label, count }) => {
                const active = code === params.country;
                return (
                  <li key={code ?? "all"}>
                    <Link
                      href={buildExploreHref({ ...params, country: code, page: 1 })}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "inline-flex items-center gap-2 border px-3 py-1.5 text-sm",
                        active
                          ? "border-primary bg-primary-fill text-primary-fill-foreground"
                          : "bg-background hover:border-foreground",
                      )}
                    >
                      {label}
                      {count !== undefined && <span className="tabular-nums opacity-70"><N value={count} /></span>}
                    </Link>
                  </li>
                );
              },
            )}
          </ul>
        </Labelled>
      )}

      {result && (params.place || params.type || params.period || params.country) && (
        <Labelled as="ul" labelKey="explore.filters.active" className="mt-4 flex flex-wrap gap-2">
          {([
            params.country && {
              key: "country",
              label: countryName(params.country),
              href: buildExploreHref({ ...params, country: undefined, page: 1 }),
            },
            params.place && { key: "place", label: params.place, href: buildExploreHref({ ...params, place: undefined, page: 1 }) },
            params.type && { key: "type", label: params.type, href: buildExploreHref({ ...params, type: undefined, page: 1 }) },
            params.period && {
              key: "period",
              label: <T k={PERIOD_LABEL_KEYS[params.period]} />,
              href: buildExploreHref({ ...params, period: undefined, page: 1 }),
            },
          ] as (false | "" | undefined | { key: string; label: ReactNode; href: string })[])
            .filter((f): f is { key: string; label: ReactNode; href: string } => !!f)
            .map((f) => (
              <li key={f.key}>
                <Link href={f.href} className="label-caps inline-flex items-center gap-2 border bg-surface-high px-3 py-1">
                  {f.label}
                  <span className="sr-only">
                    <T k="explore.filters.remove" />
                  </span>
                  <span aria-hidden>x</span>
                </Link>
              </li>
            ))}
        </Labelled>
      )}

      {result && (result.facets.place.length > 0 || result.facets.type.length > 0 || result.facets.period.length > 0) && (
        <details className="mt-4 border bg-surface-low" open={!!(params.place || params.type || params.period)}>
          <summary className="label-caps cursor-pointer px-4 py-2">
            <T k="explore.facets.summary" />
          </summary>
          <div className="grid gap-6 border-t p-4 sm:grid-cols-3">
            <FacetGroup
              title={<T k="explore.facets.place" />}
              labelKey="explore.facets.place"
              items={result.facets.place.map((f) => ({
                label: f.value as ReactNode,
                count: f.count,
                href: buildExploreHref({ ...params, place: f.value, page: 1 }),
                active: f.value === params.place,
              }))}
            />
            <FacetGroup
              title={<T k="explore.facets.type" />}
              labelKey="explore.facets.type"
              items={result.facets.type.map((f) => ({
                label: f.value as ReactNode,
                count: f.count,
                href: buildExploreHref({ ...params, type: f.value, page: 1 }),
                active: f.value === params.type,
              }))}
            />
            <FacetGroup
              title={<T k="explore.facets.period" />}
              labelKey="explore.facets.period"
              items={result.facets.period.map((f) => ({
                label: <T k={PERIOD_LABEL_KEYS[f.value]} />,
                count: f.count,
                href: buildExploreHref({ ...params, period: f.value, page: 1 }),
                active: f.value === params.period,
              }))}
            />
          </div>
        </details>
      )}

      {unavailable ? (
        <div role="alert" className="mt-8 border border-error p-6">
          <p className="font-serif text-xl"><T k="explore.unavailable.message" /></p>
          <Link href={buildExploreHref(params)} className="label-caps mt-3 inline-block border px-4 py-2 hover:bg-surface-high">
            <T k="explore.unavailable.retry" />
          </Link>
        </div>
      ) : result && result.items.length === 0 ? (
        <div className="mt-8 border bg-surface-low p-8 text-center">
          <p className="font-serif text-xl">
            <T k="explore.empty.title" />
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            <T k="explore.empty.hint" />
          </p>
        </div>
      ) : result ? (
        <>
          <p className="mt-6 text-sm text-muted-foreground" aria-live="polite">
            <T k="explore.results.count" values={{ count: result.total }} />
            {params.q && <>{" "}<T k="explore.results.forQuery" values={{ q: params.q }} /></>}
          </p>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {result.items.map((r) => (
              <li key={r.slug} className="border bg-surface-low">
                <Link href={`/heritage/${r.slug}`} className="group flex h-full gap-4 p-3 hover:bg-surface-high">
                  <Poster name={r.name} image={r.image} category={r.category} className="size-24 shrink-0" />
                  <span className="min-w-0">
                    <span className="label-caps text-muted-foreground">{r.type}</span>
                    <span className="mt-1 block font-serif text-xl leading-6 group-hover:underline">{r.name}</span>
                    {r.location && <span className="mt-1 block text-sm text-muted-foreground">{r.location}</span>}
                    {r.summary && (
                      <span className="mt-2 line-clamp-2 block text-sm text-muted-foreground">{r.summary}</span>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          {result.totalPages > 1 && (
            <Labelled as="nav" labelKey="explore.nav.pagination" className="mt-8 flex items-center justify-between">
              {result.page > 1 ? (
                <Link
                  href={buildExploreHref({ ...params, page: result.page - 1 })}
                  rel="prev"
                  className="label-caps border px-4 py-2 hover:bg-surface-high"
                >
                  <T k="explore.pagination.previous" />
                </Link>
              ) : (
                <span />
              )}
              <span className="text-sm text-muted-foreground">
                <T k="explore.pagination.page" values={{ page: result.page, total: result.totalPages }} />
              </span>
              {result.page < result.totalPages ? (
                <Link
                  href={buildExploreHref({ ...params, page: result.page + 1 })}
                  rel="next"
                  className="label-caps border px-4 py-2 hover:bg-surface-high"
                >
                  <T k="explore.pagination.next" />
                </Link>
              ) : (
                <span />
              )}
            </Labelled>
          )}
        </>
      ) : null}
    </section>
  );
}

interface FacetItem {
  label: ReactNode;
  count: number;
  href: string;
  active: boolean;
}

function FacetGroup({ title, labelKey, items }: { title: ReactNode; labelKey: string; items: FacetItem[] }) {
  if (items.length === 0) return null;
  return (
    <Labelled as="section" labelKey={labelKey}>
      <h2 className="label-caps text-muted-foreground">{title}</h2>
      <ul className="mt-2 space-y-1 text-sm">
        {items.slice(0, 12).map((i) => (
          <li key={i.href}>
            <Link
              href={i.href}
              aria-current={i.active ? "true" : undefined}
              className={cn("flex justify-between gap-3 py-1 hover:underline", i.active && "font-medium")}
            >
              <span className="truncate">{i.label}</span>
              <span className="tabular-nums text-muted-foreground"><N value={i.count} /></span>
            </Link>
          </li>
        ))}
      </ul>
    </Labelled>
  );
}
