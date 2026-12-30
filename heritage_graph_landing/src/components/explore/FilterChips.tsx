import Link from "next/link";
import { X } from "lucide-react";
import { Labelled } from "@/app/explore/explore-labels";
import { activeFilters, filterValueLabel } from "@/components/explore/ExploreFilters";
import { FILTER_ICON } from "@/components/explore/filter-labels";
import { HgIcon } from "@/components/hg-icon";
import { T } from "@/components/T";
import { buildExploreHref, type ExploreParams } from "@/lib/explore-params";
import { PERIOD_LABEL_KEYS } from "@/lib/explore-params";
import type { BrowseResult } from "@/lib/record-source";

interface FilterChipsProps {
  params: ExploreParams;
  result?: BrowseResult;
}

/** The filters that are on, by name, each a link that takes it off. */
export function FilterChips({ params, result }: FilterChipsProps) {
  const keys = activeFilters(params);
  if (keys.length === 0) return null;
  return (
    <Labelled as="ul" labelKey="explore.chips.label" className="flex flex-wrap gap-2">
      {keys.map((key) => {
        const value = filterValueLabel(key, params, result);
        return (
          <li key={key} className="max-w-full">
            <Link
              href={buildExploreHref({ ...params, [key]: undefined, page: 1, bbox: undefined })}
              className="flex min-h-11 items-center gap-2 border border-outline bg-surface-low px-3 py-1 text-sm hover:border-foreground lg:min-h-9"
            >
              <HgIcon name={FILTER_ICON[key]} size={16} className="shrink-0 text-primary" />
              <span className="min-w-0 break-words">
                <span className="text-muted-foreground">
                  <T k={`explore.facets.${key}`} />:
                </span>{" "}
                {key === "period" && params.period ? (
                  <T k={PERIOD_LABEL_KEYS[params.period]} />
                ) : (
                  (value ?? <T k="explore.chips.unknown" />)
                )}
              </span>
              <span className="sr-only">
                (<T k="explore.filters.removeHint" />)
              </span>
              <X className="size-4 shrink-0" aria-hidden />
            </Link>
          </li>
        );
      })}
    </Labelled>
  );
}
