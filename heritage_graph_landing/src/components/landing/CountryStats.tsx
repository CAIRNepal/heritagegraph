import { N } from "@/components/N";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { HgIcon } from "@/components/hg-icon";
import { CategoryCellSr, CountryName, TLabelled } from "@/components/landing/LocalizedBits";
import { T } from "@/components/T";
import { CatalogUnavailableError } from "@/lib/catalog-api";
import { CATEGORY_ICON } from "@/lib/category-icons";
import { CATEGORIES, exploreCountryHref } from "@/lib/config";
import { countryName } from "@/lib/countries";
import { offeredCategories, type HeritageCategory } from "@/lib/heritage-record";
import { statColumns } from "@/lib/stat-columns";
import { cn } from "@/lib/utils";
import type { CountryTotal } from "@/lib/record-source";
import { recordSource } from "@/lib/record-source-instance";

interface CountryStatsViewProps {
  countries: CountryTotal[];
}

function share(count: number, total: number): number {
  return total > 0 ? Math.round((count / total) * 1000) / 10 : 0;
}

/**
 * The catalogue read country by country: one ledger row per country, its name
 * and total on the left, then what it holds in each category. Every number is
 * a way into Explore, filtered to that country (and category).
 */
export function CountryStatsView({ countries }: CountryStatsViewProps) {
  if (countries.length === 0) return null;
  const total = countries.reduce((sum, c) => sum + c.count, 0);
  const several = countries.length > 1;
  // The later categories appear once any country holds one.
  const held: Record<string, number> = {};
  for (const c of countries)
    for (const [category, n] of Object.entries(c.categories)) held[category] = (held[category] ?? 0) + n;
  const offered: string[] = offeredCategories(held);
  const shown = CATEGORIES.filter((c) => offered.includes(c.slug));

  return (
    <section aria-labelledby="country-stats-h" className="mx-auto max-w-7xl px-5 pb-12 md:px-8 md:pb-16">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2 border-b pb-4">
        <h2 id="country-stats-h" className="text-2xl md:text-3xl">
          <T k="home.countries.heading" />
        </h2>
        <p className="text-sm text-muted-foreground">
          <T k="home.countries.subtitle" />
        </p>
      </div>

      <ul>
        {countries.map((c) => {
          const name = countryName(c.code);
          const pct = share(c.count, total);
          return (
            <li
              key={c.code}
              className="grid gap-6 border-b py-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,5fr)] lg:items-center lg:gap-10"
            >
              <div className="flex flex-col gap-3">
                <Link
                  href={exploreCountryHref(c.code)}
                  className="group inline-flex w-fit items-baseline gap-2 font-serif text-4xl font-semibold leading-none hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary md:text-5xl"
                >
                  <CountryName code={c.code} />
                  <ArrowRight
                    className="size-5 shrink-0 -translate-x-1 opacity-0 transition duration-200 ease-out group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                    aria-hidden
                  />
                </Link>

                <p className="flex flex-wrap items-baseline gap-x-3 text-sm text-muted-foreground">
                  <abbr title={name} className="label-caps text-brand-gold no-underline">
                    {c.code}
                  </abbr>
                  <span>
                    <span className="font-medium tabular-nums text-foreground"><N value={c.count} /></span>{" "}
                    <T k="home.countries.recordsLabel" values={{ count: c.count }} />
                    {several ? (
                      <>
                        , <T k="home.countries.share" values={{ pct }} />
                      </>
                    ) : null}
                  </span>
                </p>

                {several ? (
                  <div className="h-0.5 w-full max-w-64 bg-surface-high" aria-hidden>
                    <div className="h-full bg-wordmark-graph" style={{ width: `${Math.max(pct, 1)}%` }} />
                  </div>
                ) : null}
              </div>

              <TLabelled
                as="ul"
                labelKey="home.countries.byCategory"
                values={{ name }}
                className="flex flex-wrap gap-px border bg-border"
              >
                {shown.map(({ slug, labelKey }) => {
                  const n = c.categories[slug as HeritageCategory] ?? 0;
                  const body = (
                    <>
                      <span className="flex items-center gap-2 text-muted-foreground group-hover:text-foreground">
                        <HgIcon
                          name={CATEGORY_ICON[slug as HeritageCategory]}
                          size={18}
                          className={n > 0 ? "shrink-0 text-primary" : "shrink-0 opacity-50"}
                        />
                        <span className="label-caps">
                          <T k={labelKey} />
                        </span>
                      </span>
                      <span className={n > 0 ? "font-serif text-3xl font-semibold tabular-nums leading-none" : "font-serif text-3xl font-semibold leading-none text-muted-foreground/60"}>
                        <N value={n} />
                        <span className="sr-only">
                          {" "}
                          <CategoryCellSr slug={slug} code={c.code} />
                        </span>
                      </span>
                    </>
                  );
                  return (
                    <li
                      key={slug}
                      className={cn(
                        "min-w-0 grow basis-[calc(50%-1px)] bg-background sm:basis-[calc(33.333%-1px)]",
                        statColumns(shown.length, "xl"),
                      )}
                    >
                      {n > 0 ? (
                        <Link
                          href={exploreCountryHref(c.code, slug)}
                          className="group flex h-full flex-col gap-4 p-4 transition-colors hover:bg-surface-low focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                        >
                          {body}
                        </Link>
                      ) : (
                        <div className="flex h-full flex-col gap-4 p-4">{body}</div>
                      )}
                    </li>
                  );
                })}
              </TLabelled>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Reads the per-country totals from the catalog. In an outage the section is left out. */
export async function CountryStats() {
  try {
    const { countries } = await recordSource.browse({ pageSize: 1 });
    return <CountryStatsView countries={countries} />;
  } catch (e) {
    if (e instanceof CatalogUnavailableError) return null;
    throw e;
  }
}
