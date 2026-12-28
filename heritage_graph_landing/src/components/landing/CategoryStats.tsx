import { N } from "@/components/N";
import Link from "next/link";

import { HgIcon } from "@/components/hg-icon";
import { T } from "@/components/T";
import { CatalogUnavailableError } from "@/lib/catalog-api";
import { CATEGORY_ICON } from "@/lib/category-icons";
import { APP_URL, CATEGORIES, exploreHref } from "@/lib/config";
import { offeredCategories, type HeritageCategory } from "@/lib/heritage-record";
import { cn } from "@/lib/utils";
import { statColumns } from "@/lib/stat-columns";
import { recordSource } from "@/lib/record-source-instance";

interface CategoryStatsViewProps {
  /** Undefined while loading (placeholder bars); null when the catalog is unavailable (links only). */
  counts?: Record<HeritageCategory, number> | null;
}

/** One hairline band of the categories: icon, label and published record count, each a way into Explore. */
export function CategoryStatsView({ counts }: CategoryStatsViewProps) {
  const offered: string[] = offeredCategories(counts);
  const shown = CATEGORIES.filter((c) => offered.includes(c.slug));
  return (
    <section aria-labelledby="category-stats-h" className="mx-auto max-w-7xl px-5 pb-12 md:px-8 md:pb-16">
      <h2 id="category-stats-h" className="sr-only">
        <T k="home.categoryStats.heading" />
      </h2>
      {/* Flexed, not a grid: a short last row stretches instead of leaving blank cells. */}
      <ul className="flex flex-wrap gap-px border bg-border" aria-busy={counts === undefined}>
        {shown.map(({ slug, labelKey }) => {
          const n = counts?.[slug as HeritageCategory];
          if (counts && !n) {
            // Nothing to browse yet: ask for the first record rather than print "0".
            return (
              <li key={slug} className={cn("grow basis-[calc(50%-1px)] bg-background sm:basis-[calc(33.333%-1px)]", statColumns(shown.length))}>
                <a
                  href={`${APP_URL}/contribute`}
                  className="group flex h-full flex-col gap-5 p-5 transition-colors hover:bg-surface-low focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary md:p-6"
                >
                  <span className="flex items-center gap-2.5 text-muted-foreground group-hover:text-foreground">
                    <HgIcon name={CATEGORY_ICON[slug as HeritageCategory]} size={22} className="shrink-0 text-primary" />
                    <span className="label-caps">
                      <T k={labelKey} />
                    </span>
                  </span>
                  <span className="flex items-center gap-2 text-sm underline underline-offset-4">
                    <HgIcon name="contribute" size={18} className="shrink-0" />
                    <T k="home.categoryStats.addFirst" />
                  </span>
                </a>
              </li>
            );
          }
          return (
            <li key={slug} className={cn("grow basis-[calc(50%-1px)] bg-background sm:basis-[calc(33.333%-1px)]", statColumns(shown.length))}>
              <Link
                href={exploreHref(slug)}
                className="group flex h-full flex-col gap-5 p-5 transition-colors hover:bg-surface-low focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary md:p-6"
              >
                <span className="flex items-center gap-2.5 text-muted-foreground group-hover:text-foreground">
                  <HgIcon name={CATEGORY_ICON[slug as HeritageCategory]} size={22} className="shrink-0 text-primary" />
                  <span className="label-caps">
                    <T k={labelKey} />
                  </span>
                </span>
                {counts ? (
                  <span className="font-serif text-4xl tabular-nums leading-none">
                    <N value={n ?? 0} />
                    <span className="sr-only">
                      {" "}
                      <T k="home.categoryStats.recordsSr" />
                    </span>
                  </span>
                ) : counts === undefined ? (
                  <span aria-hidden className="block h-9 w-16 bg-surface-high" />
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Reads the per-category totals from the catalog. In an outage the band keeps its links and drops the numbers. */
export async function CategoryStats() {
  try {
    const { counts } = await recordSource.browse({ pageSize: 1 });
    return <CategoryStatsView counts={counts} />;
  } catch (e) {
    if (e instanceof CatalogUnavailableError) return <CategoryStatsView counts={null} />;
    throw e;
  }
}
