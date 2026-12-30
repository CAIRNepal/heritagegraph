"use client";

import { useTranslations } from "next-intl";
import { useId, useMemo } from "react";

import { ListFilter, ListSearch } from "@/components/list-controls";
import { ListPager } from "@/components/list-pager";
import { ListNoMatches } from "@/components/list-states";
import { useListState } from "@/hooks/use-list-state";
import type { CatalogPreviewEntry } from "@/lib/dataset-submission/types";

const ROWS_PER_PAGE = 20;
const ALL = "all";

interface CatalogPreviewTableProps {
  entries: CatalogPreviewEntry[];
}

/** Records that approval would create or update in the public catalog. Text is escaped React text. */
export function CatalogPreviewTable({ entries }: CatalogPreviewTableProps) {
  const t = useTranslations("datasetModeration");
  const tPreview = useTranslations("catalogPreview");
  const tList = useTranslations("list");
  const listId = useId();
  const list = useListState({ prefix: "preview", pageSize: ROWS_PER_PAGE, filters: { q: "", action: ALL } });
  const { q, action } = list.filters;

  const updates = useMemo(() => entries.filter((e) => e.action === "update").length, [entries]);
  const matching = useMemo(() => {
    const needle = q.toLowerCase();
    return entries.filter(
      (e) =>
        (action === ALL || (action === "update") === (e.action === "update")) &&
        (!needle || e.label.toLowerCase().includes(needle) || e.key.toLowerCase().includes(needle)),
    );
  }, [entries, q, action]);
  const from = (list.page - 1) * list.pageSize;

  return (
    <section aria-labelledby="ds-preview" className="flex flex-col gap-2">
      <h2 id="ds-preview" className="text-lg font-semibold">
        {t("previewHeading")}
      </h2>
      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("previewEmpty")}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t("previewIntro")}</p>
          {entries.length > ROWS_PER_PAGE ? (
            <>
              <p className="text-sm">{tPreview("totals", { create: entries.length - updates, update: updates })}</p>
              <div className="flex flex-col gap-3 sm:flex-row">
                <ListSearch value={q} onChange={(next) => list.setFilters({ q: next })} label={tPreview("search")} />
                <ListFilter
                  label={tPreview("action")}
                  value={action}
                  onChange={(next) => list.setFilters({ action: next })}
                  options={[
                    { value: ALL, label: tList("allActions") },
                    { value: "create", label: t("actionCreate") },
                    { value: "update", label: t("actionUpdate") },
                  ]}
                />
              </div>
            </>
          ) : null}
          {matching.length === 0 ? (
            <ListNoMatches onClear={() => list.setFilters({ q: "", action: ALL })} />
          ) : (
            <div id={listId} className="overflow-x-auto border">
              <table aria-label={t("previewHeading")} className="w-full text-left text-sm">
                <thead className="border-b bg-muted/50">
                  <tr>
                    <th scope="col" className="p-2 font-medium">
                      {t("previewLabel")}
                    </th>
                    <th scope="col" className="p-2 font-medium">
                      {t("previewKey")}
                    </th>
                    <th scope="col" className="p-2 font-medium">
                      {t("previewAction")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {matching.slice(from, from + list.pageSize).map((e, i) => (
                    <tr key={`${e.iri}-${i}`}>
                      <td className="p-2">{e.label}</td>
                      <td className="p-2 font-mono">{e.key}</td>
                      <td className="p-2 font-medium">
                        {e.action === "update" ? t("actionUpdate") : t("actionCreate")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <ListPager
            page={list.page}
            pageSize={list.pageSize}
            pageSizes={list.pageSizes}
            total={matching.length}
            onPage={list.setPage}
            onPageSize={list.setPageSize}
            listId={listId}
          />
        </>
      )}
    </section>
  );
}
