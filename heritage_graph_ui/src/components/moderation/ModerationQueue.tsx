"use client";

import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { IconAlertTriangle } from "@tabler/icons-react";

import { formatDate } from "@/components/contribute/dataset/MySubmissionsList";
import { ListSearch } from "@/components/list-controls";
import { ListPager } from "@/components/list-pager";
import { ListEmpty, ListError, ListNoMatches, ListSkeleton } from "@/components/list-states";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useListState } from "@/hooks/use-list-state";
import { usePagedList } from "@/hooks/use-paged-list";
import { fetchModerationQueue, fetchSubmission } from "@/lib/dataset-submission/api";
import { STATUS_LABELS } from "@/lib/dataset-submission/constants";
import { needsExistingAcknowledgement } from "@/lib/dataset-submission/report";
import type { DatasetSubmissionListItem } from "@/lib/dataset-submission/types";
import { cn } from "@/lib/utils";

const COLUMNS = ["title", "institution", "contributor", "submitted", "records", "status", "flags"] as const;
/** Each row's detail is fetched for its markers, so pages stay small. */
const PAGE_SIZES = [10, 20, 50] as const;

interface RowFlags {
  existing: boolean;
  sensitive: boolean;
}

/**
 * Moderator queue. The queue endpoint's rows carry no warning data, so each
 * row's detail is fetched to compute the markers; a failed lookup just leaves
 * that row without a marker (the detail page always shows the warnings).
 */
export function ModerationQueue() {
  const t = useTranslations("datasetModeration");
  const tLists = useTranslations("datasetLists");
  const { data: session } = useSession();
  const token = session?.accessToken;
  const listId = useId();
  const { page, pageSize, pageSizes, filters, setPage, setPageSize, setFilters } = useListState({
    pageSizes: PAGE_SIZES,
    filters: { q: "" },
  });
  const { q } = filters;

  const load = useCallback(
    () => fetchModerationQueue(token ?? "", { page, pageSize, search: q }),
    [token, page, pageSize, q],
  );
  const { rows, total, loading, error, reload } = usePagedList<DatasetSubmissionListItem>(token ? load : null);
  const [flags, setFlags] = useState<Record<string, RowFlags>>({});

  useEffect(() => {
    if (!token || !rows) return;
    let cancelled = false;
    for (const item of rows) {
      fetchSubmission(token, item.id)
        .then((d) => {
          if (cancelled) return;
          setFlags((prev) => ({
            ...prev,
            [item.id]: {
              existing: needsExistingAcknowledgement(d.validation_report ?? {}),
              sensitive: Boolean(d.contains_sensitive),
            },
          }));
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [token, rows]);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 md:p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </header>

      {q || total > 0 ? (
        <ListSearch value={q} onChange={(next) => setFilters({ q: next })} label={tLists("search")} />
      ) : null}

      {error ? (
        <ListError message={t("loadError")} onRetry={() => void reload()} />
      ) : rows === null ? (
        <>
          <p className="sr-only">{t("loading")}</p>
          <ListSkeleton rows={8} />
        </>
      ) : rows.length > 0 ? (
        <div id={listId} aria-busy={loading} className={cn("border bg-card", loading && "opacity-60")}>
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                {COLUMNS.map((c) => (
                  <TableHead key={c} scope="col">
                    {t(`cols.${c}`)}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const f = flags[r.id];
                return (
                  <TableRow key={r.id}>
                    <TableCell className="min-w-48 whitespace-normal">
                      <Link href={`/moderation/${r.id}`} className="font-medium underline">
                        {r.title}
                      </Link>
                    </TableCell>
                    <TableCell className="min-w-32 whitespace-normal">{r.institution}</TableCell>
                    <TableCell>{r.contributor}</TableCell>
                    <TableCell>{formatDate(r.created_at)}</TableCell>
                    <TableCell className="tabular-nums">{r.subject_count}</TableCell>
                    <TableCell className="min-w-32 whitespace-normal">{STATUS_LABELS[r.status] ?? r.status}</TableCell>
                    <TableCell className="min-w-44 whitespace-normal">
                      <ul className="flex flex-col gap-1">
                        {f?.sensitive ? (
                          <li className="flex items-center gap-1">
                            <IconAlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                            <span>{t("flagSensitive")}</span>
                          </li>
                        ) : null}
                        {f?.existing ? (
                          <li className="flex items-center gap-1">
                            <IconAlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                            <span>{t("flagExisting")}</span>
                          </li>
                        ) : null}
                      </ul>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : q ? (
        <ListNoMatches onClear={() => setFilters({ q: "" })} />
      ) : total === 0 ? (
        <ListEmpty icon="datasets" title={t("empty")} />
      ) : null}
      <ListPager
        page={page}
        pageSize={pageSize}
        pageSizes={pageSizes}
        total={total}
        onPage={setPage}
        onPageSize={setPageSize}
        listId={listId}
        busy={loading}
      />
    </div>
  );
}
