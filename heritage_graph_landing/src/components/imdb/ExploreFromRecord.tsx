import Link from "next/link";
import { HgIcon } from "@/components/hg-icon";
import { N } from "@/components/N";
import { T } from "@/components/T";
import { typeIcon } from "@/components/explore/filter-labels";
import { CatalogUnavailableError, type RelationKey } from "@/lib/catalog-api";
import { buildExploreHref } from "@/lib/explore-params";
import type { HeritageCategory, HeritageRecord } from "@/lib/heritage-record";
import type { BrowseResult, RecordSource } from "@/lib/record-source";

/** The relation filter a record of this category is the value of. */
const FILTER_FOR: Partial<Record<HeritageCategory, RelationKey>> = {
  places: "within",
  deities: "deity",
  traditions: "tradition",
  festivals: "festival",
};
const TYPES_SHOWN = 6;

export interface RelatedSearch {
  filter: RelationKey;
  result: BrowseResult;
}

/** The catalog narrowed to this record, when other records are linked to it. */
export async function relatedSearch(record: HeritageRecord, source: RecordSource): Promise<RelatedSearch | undefined> {
  const filter = FILTER_FOR[record.category];
  if (!filter) return undefined;
  try {
    const query = { [filter]: record.slug, pageSize: 1 };
    const result = await source.browse({ ...query, facets: true }).catch((e) => {
      // Out of facet budget, or too busy for facets: keep the link, without the types.
      if (e instanceof CatalogUnavailableError && (e.status === 429 || e.status === 503)) return source.browse(query);
      throw e;
    });
    return result.total > 0 ? { filter, result } : undefined;
  } catch {
    // A shortcut; its failure must not take the record page down.
    return undefined;
  }
}

interface ExploreFromRecordProps {
  record: HeritageRecord;
  search: RelatedSearch;
}

/** "See all 48 records in Kathmandu", and the same by type of structure. */
export function ExploreFromRecord({ record, search: { filter, result } }: ExploreFromRecordProps) {
  const href = (extra: { type?: string; view?: "map" } = {}) => buildExploreHref({ [filter]: record.slug, ...extra });
  const tree = result.facets.typeTree ?? [];
  // The individual types, not their groupings, largest first.
  const types = tree
    .filter((t) => !tree.some((other) => other.parent === t.value))
    .sort((a, b) => b.count - a.count)
    .slice(0, TYPES_SHOWN);

  return (
    <div className="border bg-surface-low">
      <Link href={href()} className="group flex items-center gap-3 p-4 hover:bg-surface-high">
        <HgIcon name={filter === "within" ? "place" : "search"} size={24} className="shrink-0 text-primary" />
        <span className="font-serif text-xl leading-6 group-hover:underline">
          <T
            k={filter === "within" ? "recordSections.explore.seeAll" : "recordSections.explore.seeLinked"}
            values={{ count: result.total, name: record.name }}
          />
        </span>
      </Link>
      <ul className="flex flex-wrap gap-2 border-t p-3">
        {types.map((t) => (
          <li key={t.value}>
            <Link href={href({ type: t.value })} className="flex min-h-11 items-center gap-2 border px-3 text-sm hover:border-foreground lg:min-h-9">
              <HgIcon name={typeIcon(t.value)} size={16} />
              {t.label}
              <span className="tabular-nums text-muted-foreground">
                <N value={t.count} />
              </span>
            </Link>
          </li>
        ))}
        <li>
          <Link href={href({ view: "map" })} className="flex min-h-11 items-center gap-2 border px-3 text-sm hover:border-foreground lg:min-h-9">
            <HgIcon name="map" size={16} />
            <T k="recordSections.explore.onMap" />
          </Link>
        </li>
      </ul>
    </div>
  );
}
