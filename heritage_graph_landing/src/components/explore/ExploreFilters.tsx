import Link from "next/link";
import { X } from "lucide-react";
import { Labelled } from "@/app/explore/explore-labels";
import { N } from "@/components/N";
import { T } from "@/components/T";
import { countryName, placeWithin } from "@/lib/countries";
import { PERIOD_LABELS, PERIOD_LABEL_KEYS, buildExploreHref, clearedFilters, type ExploreParams } from "@/lib/explore-params";
import type { PeriodKey } from "@/lib/catalog-api";
import type { BrowseResult } from "@/lib/record-source";
import { cn } from "@/lib/utils";

type FilterKey = "country" | "place" | "type" | "period";

interface FilterItem {
  value: string;
  label: string;
  /** Missing when the server no longer lists the active value. */
  count?: number;
}

interface FilterGroup {
  key: FilterKey;
  title: string;
  items: FilterItem[];
}

/** Options shown before "more". */
const SHOWN = 6;

/** The filter groups worth showing: options that hold records, plus whatever is active. */
export function filterGroups(params: ExploreParams, result: BrowseResult): FilterGroup[] {
  const groups: FilterGroup[] = [
    {
      key: "country",
      title: "Country",
      items: result.countries.map((c) => ({ value: c.code, label: countryName(c.code), count: c.count })),
    },
    {
      key: "period",
      title: "Period",
      items: result.facets.period.map((f) => ({ value: f.value, label: PERIOD_LABELS[f.value], count: f.count })),
    },
    {
      key: "type",
      title: "Type",
      items: result.facets.type.map((f) => ({ value: f.value, label: f.value, count: f.count })),
    },
    {
      key: "place",
      title: "Place",
      items: result.facets.place.map((f) => ({ value: f.value, label: placeWithin(f.value, params.country), count: f.count })),
    },
  ];
  return groups
    .map((g) => {
      const active = params[g.key];
      const items = g.items.filter((i) => (i.count ?? 0) > 0 || i.value === active);
      if (active && !items.some((i) => i.value === active)) {
        const label =
          g.key === "country" ? countryName(active) : g.key === "period" ? PERIOD_LABELS[params.period!] : active;
        items.unshift({ value: active, label });
      }
      return { ...g, items };
    })
    .filter((g) => {
      if (g.items.length === 0) return false;
      // "Other" on its own narrows nothing a reader could name.
      return !(g.key === "type" && g.items.length === 1 && g.items[0].value === "Other" && !params.type);
    });
}

export function activeFilterCount(params: ExploreParams): number {
  return [params.country, params.place, params.type, params.period].filter(Boolean).length;
}

interface ExploreFiltersProps {
  params: ExploreParams;
  groups: FilterGroup[];
}

/** Every filter as a plain link: choosing an option adds it, choosing it again removes it. */
export function ExploreFilters({ params, groups }: ExploreFiltersProps) {
  return (
    <div className="flex flex-col gap-6">
      {activeFilterCount(params) > 0 && (
        <Link href={buildExploreHref(clearedFilters(params))} className="w-fit py-1 text-sm underline underline-offset-4">
          <T k="explore.filters.clearAll" />
        </Link>
      )}
      {groups.map((g) => {
        const row = (i: FilterItem) => {
          const active = i.value === params[g.key];
          return (
            <li key={i.value}>
              <Link
                href={buildExploreHref({ ...params, [g.key]: active ? undefined : i.value, page: 1 })}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "flex min-h-11 items-center justify-between gap-3 px-3 py-1.5 text-sm lg:min-h-9",
                  active ? "bg-primary-fill text-primary-fill-foreground" : "hover:bg-surface-high",
                )}
              >
                <span className="min-w-0 break-words">
                  {g.key === "period" ? <T k={PERIOD_LABEL_KEYS[i.value as PeriodKey]} /> : i.label}{" "}
                  {active && (
                    <span className="sr-only">
                      (<T k="explore.filters.removeHint" />)
                    </span>
                  )}
                </span>
                <span className={cn("flex shrink-0 items-center gap-2 tabular-nums", !active && "text-muted-foreground")}>
                  {i.count !== undefined && <N value={i.count} />}
                  {active && <X className="size-4" aria-hidden />}
                </span>
              </Link>
            </li>
          );
        };
        const rest = g.items.slice(SHOWN);
        return (
          <Labelled as="section" key={g.key} labelKey={`explore.facets.${g.key}`}>
            <h2 className="border-b px-3 pb-2 font-sans text-sm font-medium">
              <T k={`explore.facets.${g.key}`} />
            </h2>
            <ul className="pt-1">{g.items.slice(0, SHOWN).map(row)}</ul>
            {rest.length > 0 && (
              <details open={rest.some((i) => i.value === params[g.key])} className="group">
                <summary className="flex min-h-11 cursor-pointer list-none items-center px-3 text-sm underline underline-offset-4 lg:min-h-9 [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">
                    <T k="explore.filters.showMore" values={{ count: rest.length }} />
                  </span>
                  <span className="hidden group-open:inline">
                    <T k="explore.filters.showFewer" />
                  </span>
                </summary>
                <ul>{rest.map(row)}</ul>
              </details>
            )}
          </Labelled>
        );
      })}
    </div>
  );
}
