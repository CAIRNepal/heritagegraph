import Link from "next/link";
import { X } from "lucide-react";
import { Labelled } from "@/app/explore/explore-labels";
import { FILTER_ICON, typeIcon, type FilterKey } from "@/components/explore/filter-labels";
import { HgIcon, type HgIconName } from "@/components/hg-icon";
import { N } from "@/components/N";
import { T } from "@/components/T";
import { countryName, placeWithin } from "@/lib/countries";
import { PERIOD_LABELS, PERIOD_LABEL_KEYS, buildExploreHref, clearedFilters, relationFilters, type ExploreParams } from "@/lib/explore-params";
import { RELATION_KEYS, collectionKeys, type CollectionKey, type PeriodKey } from "@/lib/catalog-api";
import { languageName } from "@/lib/language-name";
import { humanize } from "@/lib/catalog-mapping";
import type { BrowseResult } from "@/lib/record-source";
import { cn } from "@/lib/utils";

interface FilterItem {
  value: string;
  label: string;
  /** Missing when the server no longer lists the active value. */
  count?: number;
  /** 1 for a type listed under the structure class before it. */
  depth?: number;
  icon?: HgIconName;
}

interface FilterGroup {
  key: FilterKey;
  title: string;
  items: FilterItem[];
  /** How many options are shown before "more". */
  shown?: number;
}

/** A type as the backend compares it: case, spaces, hyphens and underscores aside. */
const typeKey = (value: string) => value.replace(/[\s_-]+/g, "").toLowerCase();

function same(key: FilterKey, a: string, b: string | undefined): boolean {
  return key === "type" ? b !== undefined && typeKey(a) === typeKey(b) : a === b;
}

/** The structure classes as an indented tree, then the types outside it. */
function typeItems(result: BrowseResult): FilterItem[] {
  const tree = result.facets.typeTree ?? [];
  const inTree = new Set(tree.map((t) => typeKey(t.value)));
  return [
    ...tree.map((t) => ({
      value: t.value,
      label: t.label,
      count: t.count,
      depth: t.parent ? 1 : 0,
      icon: typeIcon(t.value),
    })),
    ...result.facets.type
      .filter((f) => !inTree.has(typeKey(f.value)))
      .map((f) => ({ value: f.value, label: humanize(f.value), count: f.count })),
  ];
}

/** Options shown before "more". */
const SHOWN = 6;

function isCollectionKey(params: ExploreParams, key: FilterKey): key is CollectionKey {
  return (collectionKeys(params.category) as readonly FilterKey[]).includes(key);
}

/** The value a filter has in the URL, if it is on. */
export function activeValue(params: ExploreParams, key: FilterKey): string | undefined {
  return isCollectionKey(params, key) ? params.collection?.[key] : params[key as Exclude<FilterKey, CollectionKey>];
}

/** The search with one filter set, or taken off with `undefined`, back on its first page. */
export function withFilter(params: ExploreParams, key: FilterKey, value: string | undefined): ExploreParams {
  const next = { ...params, page: 1, bbox: undefined };
  return isCollectionKey(params, key)
    ? { ...next, collection: { ...params.collection, [key]: value } }
    : { ...next, [key]: value };
}

const collectionLabel = (key: CollectionKey, value: string) => (key === "language" ? languageName(value) : value);

/** The filter groups worth showing: options that hold records, plus whatever is active. */
export function filterGroups(params: ExploreParams, result: BrowseResult): FilterGroup[] {
  const collection = collectionKeys(params.category);
  // A category's own type filter says the same as the general one, in its own words.
  const ownType = collection.some((k) => k === "object_type" || k === "document_type") && !params.type;
  const groups: FilterGroup[] = [
    ...collection.map((key) => ({
      key,
      title: key,
      items: (result.facets.collection?.[key] ?? []).map((f) => ({ ...f, label: collectionLabel(key, f.value) })),
    })),
    {
      key: "country",
      title: "Country",
      items: result.countries.map((c) => ({ value: c.code, label: countryName(c.code), count: c.count })),
    },
    ...RELATION_KEYS.map((key) => ({
      key,
      title: key,
      items: (result.facets.related?.[key] ?? []).map((f) => ({ value: f.value, label: f.name, count: f.count })),
    })),
    {
      key: "period",
      title: "Period",
      items: result.facets.period.map((f) => ({ value: f.value, label: PERIOD_LABELS[f.value], count: f.count })),
    },
    {
      key: "type",
      title: "Type",
      items: typeItems(result),
      // The whole tree stays in view; a cut through it would hide a parent's children.
      shown: Math.max(SHOWN, result.facets.typeTree?.length ?? 0),
    },
    {
      key: "place",
      title: "Place",
      items: result.facets.place.map((f) => ({ value: f.value, label: placeWithin(f.value, params.country), count: f.count })),
    },
  ];
  // Recorded place links supersede the free-text place names when both exist.
  const linkedPlaces = (result.facets.related?.within?.length ?? 0) > 0;
  return groups
    .map((g) => {
      const active = activeValue(params, g.key);
      const items = g.items.filter((i) => (i.count ?? 0) > 0 || same(g.key, i.value, active));
      if (active && !items.some((i) => same(g.key, i.value, active))) {
        items.unshift({ value: active, label: filterValueLabel(g.key, params, result) ?? active });
      }
      return { ...g, items };
    })
    .filter((g) => {
      if (g.items.length === 0 || (g.key === "type" && ownType)) return false;
      if (g.key === "place" && linkedPlaces && !params.place) return false;
      // "Other" on its own narrows nothing a reader could name.
      return !(g.key === "type" && g.items.length === 1 && g.items[0].value === "Other" && !params.type);
    });
}

/** The words for an active filter's value; undefined when a record's name is not known. */
export function filterValueLabel(key: FilterKey, params: ExploreParams, result?: BrowseResult): string | undefined {
  const value = activeValue(params, key);
  if (!value) return undefined;
  if (isCollectionKey(params, key)) return collectionLabel(key, value);
  if (key === "country") return countryName(value);
  if (key === "period") return PERIOD_LABELS[params.period!];
  if (key === "place") return placeWithin(value, params.country);
  if (key === "type") {
    const node = result?.facets.typeTree?.find((t) => same(key, t.value, value));
    return node?.label ?? humanize(value);
  }
  return result?.applied?.[key as (typeof RELATION_KEYS)[number]]?.name;
}

/** The filters that are on, in the order the panel lists them. */
export function activeFilters(params: ExploreParams): FilterKey[] {
  const keys = [...collectionKeys(params.category), "country", ...RELATION_KEYS, "period", "type", "place"] as const;
  return keys.filter((key) => activeValue(params, key));
}

export function activeFilterCount(params: ExploreParams): number {
  const own = collectionKeys(params.category).filter((key) => params.collection?.[key]).length;
  return own + [params.country, params.place, params.type, params.period].filter(Boolean).length + relationFilters(params).length;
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
          const active = same(g.key, i.value, activeValue(params, g.key));
          return (
            <li key={i.value} className={cn(i.depth && "border-l ml-4")}>
              <Link
                href={buildExploreHref(withFilter(params, g.key, active ? undefined : i.value))}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "flex min-h-11 items-center justify-between gap-3 px-3 py-1.5 text-sm lg:min-h-9",
                  active ? "bg-primary-fill text-primary-fill-foreground" : "hover:bg-surface-high",
                )}
              >
                <span className="flex min-w-0 items-center gap-2 break-words">
                  {i.icon && <HgIcon name={i.icon} size={16} className="shrink-0" />}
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
        const shown = g.shown ?? SHOWN;
        const rest = g.items.slice(shown);
        return (
          <Labelled as="section" key={g.key} labelKey={`explore.facets.${g.key}`}>
            <h2 className="flex items-center gap-2 border-b px-3 pb-2 font-sans text-sm font-medium">
              <HgIcon name={FILTER_ICON[g.key]} size={18} />
              <T k={`explore.facets.${g.key}`} />
            </h2>
            <ul className="pt-1">{g.items.slice(0, shown).map(row)}</ul>
            {rest.length > 0 && (
              <details open={rest.some((i) => same(g.key, i.value, activeValue(params, g.key)))} className="group">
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
