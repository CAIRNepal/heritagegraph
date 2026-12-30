"use client";

import { useTranslations } from "next-intl";
import { useId, useMemo } from "react";

import { ListFilter, ListSearch } from "@/components/list-controls";
import { ListPager } from "@/components/list-pager";
import { ListNoMatches } from "@/components/list-states";
import { useListState } from "@/hooks/use-list-state";
import { groupViolations, propertyLabel } from "@/lib/dataset-submission/report";
import type { ShaclViolation } from "@/lib/dataset-submission/types";

const RECORDS_PER_PAGE = 10;
const ALL = "all";

interface ValidationIssuesProps {
  violations: ShaclViolation[];
}

/**
 * Problems of a dataset, grouped by record. A report can hold thousands, so
 * long ones are paged by record and can be narrowed by property or text.
 */
export function ValidationIssues({ violations }: ValidationIssuesProps) {
  const t = useTranslations("validationIssues");
  const listId = useId();
  const list = useListState({
    prefix: "issue",
    pageSize: RECORDS_PER_PAGE,
    filters: { q: "", kind: ALL },
  });
  const { q, kind } = list.filters;

  const recordCount = useMemo(() => groupViolations(violations).length, [violations]);
  const kinds = useMemo(() => {
    const counts = new Map<string, number>();
    for (const v of violations) counts.set(v.path ?? "", (counts.get(v.path ?? "") ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  }, [violations]);

  const groups = useMemo(() => {
    const needle = q.toLowerCase();
    return groupViolations(
      violations.filter(
        (v) =>
          (kind === ALL || (v.path ?? "") === kind) &&
          (!needle ||
            [v.focus_node, v.message, v.value, propertyLabel(v.path)].some((text) =>
              text?.toLowerCase().includes(needle),
            )),
      ),
    );
  }, [violations, q, kind]);

  const long = recordCount > RECORDS_PER_PAGE;
  const from = (list.page - 1) * list.pageSize;

  return (
    <div className="flex flex-col gap-3">
      <h3 className="font-medium">
        Problems found in {recordCount === 1 ? "1 record" : `${recordCount.toLocaleString("en-US")} records`}
      </h3>
      {long ? (
        <>
          <p className="text-sm text-muted-foreground">
            {t("summary", { problems: violations.length, records: recordCount })}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <ListSearch value={q} onChange={(next) => list.setFilters({ q: next })} label={t("search")} />
            <ListFilter
              label={t("kind")}
              value={kind}
              onChange={(next) => list.setFilters({ kind: next })}
              className="sm:w-64"
              options={[
                { value: ALL, label: t("allKinds") },
                ...kinds
                  .filter(([path]) => path)
                  .map(([path, n]) => ({ value: path, label: `${propertyLabel(path)} (${n.toLocaleString("en-US")})` })),
              ]}
            />
          </div>
        </>
      ) : null}

      {groups.length === 0 ? (
        <ListNoMatches onClear={() => list.setFilters({ q: "", kind: ALL })} />
      ) : (
        <div id={listId} className="flex flex-col gap-3">
          {groups.slice(from, from + list.pageSize).map((group) => (
            <div key={group.focusNode} role="group" aria-label={`Record ${group.focusNode}`} className="border p-3">
              <p className="break-all font-mono text-sm">{group.focusNode}</p>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-sm">
                {group.violations.map((v, i) => (
                  <li key={i}>
                    <strong>{propertyLabel(v.path)}</strong>: {v.message}
                    {v.value ? <span className="text-muted-foreground"> (value: {v.value})</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      <ListPager
        page={list.page}
        pageSize={list.pageSize}
        pageSizes={list.pageSizes}
        total={groups.length}
        onPage={list.setPage}
        onPageSize={list.setPageSize}
        listId={listId}
      />
    </div>
  );
}
