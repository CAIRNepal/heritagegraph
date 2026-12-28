"use client";

import { useCallback, useId } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";

import { ListFilter, ListSearch } from "@/components/list-controls";
import { ListPager } from "@/components/list-pager";
import { ListEmpty, ListError, ListNoMatches, ListSkeleton } from "@/components/list-states";
import { Button } from "@/components/ui/button";
import { useListState } from "@/hooks/use-list-state";
import { usePagedList } from "@/hooks/use-paged-list";
import { fetchMySubmissions } from "@/lib/dataset-submission/api";
import { STATUS_LABELS } from "@/lib/dataset-submission/constants";
import type { DatasetSubmissionListItem } from "@/lib/dataset-submission/types";
import { cn } from "@/lib/utils";

import { SubmissionStatusLabel } from "./ValidationReport";
import { useLocale } from "next-intl";
import { formatDateTime } from "@/lib/format";

const ALL = "all";

export function formatDate(iso: string, locale?: string): string {
  // Callers outside a component may omit the locale; <html lang> follows the interface locale.
  const lang = locale ?? (typeof document !== "undefined" ? document.documentElement.lang : "");
  return formatDateTime(lang || "en", iso, iso);
}

export function MySubmissionsList() {
  const t = useTranslations("datasetLists");
  const locale = useLocale();
  const { data: session } = useSession();
  const token = session?.accessToken;
  const listId = useId();
  const { page, pageSize, pageSizes, filters, setPage, setPageSize, setFilters } = useListState({
    filters: { q: "", status: ALL },
  });
  const { q, status } = filters;

  const load = useCallback(
    () =>
      fetchMySubmissions(token ?? "", {
        page,
        pageSize,
        search: q,
        status: status === ALL ? undefined : status,
      }),
    [token, page, pageSize, q, status],
  );
  const { rows, total, loading, error, reload } = usePagedList<DatasetSubmissionListItem>(token ? load : null);
  const filtered = q !== "" || status !== ALL;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4 md:p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-semibold">My dataset submissions</h1>
        <Link href="/contribute/dataset" className="text-sm underline">
          Upload a dataset
        </Link>
      </header>

      {filtered || total > 0 ? (
        <div className="flex flex-col gap-3 sm:flex-row">
          <ListSearch value={q} onChange={(next) => setFilters({ q: next })} label={t("search")} />
          <ListFilter
            label={t("status")}
            value={status}
            onChange={(next) => setFilters({ status: next })}
            className="sm:w-60"
            options={[
              { value: ALL, label: t("anyStatus") },
              ...Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
            ]}
          />
        </div>
      ) : null}

      {error ? (
        <ListError message="Could not load your submissions. Try again later." onRetry={() => void reload()} />
      ) : rows === null ? (
        <ListSkeleton />
      ) : rows.length > 0 ? (
        <ul id={listId} aria-busy={loading} className={cn("flex flex-col divide-y border bg-card", loading && "opacity-60")}>
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
              <div className="flex min-w-0 flex-col">
                <Link href={`/contribute/dataset/${r.id}`} className="font-medium underline">
                  {r.title}
                </Link>
                <span className="text-sm text-muted-foreground">{formatDate(r.created_at, locale)}</span>
              </div>
              <SubmissionStatusLabel status={r.status} />
            </li>
          ))}
        </ul>
      ) : filtered ? (
        <ListNoMatches onClear={() => setFilters({ q: "", status: ALL })} />
      ) : total === 0 ? (
        <ListEmpty
          icon="datasets"
          title="No dataset submissions yet"
          description={t("mineEmpty")}
          action={
            <Button asChild variant="outline">
              <Link href="/contribute/dataset">Upload a dataset</Link>
            </Button>
          }
        />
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
