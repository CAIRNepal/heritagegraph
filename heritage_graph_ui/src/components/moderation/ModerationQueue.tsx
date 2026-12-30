"use client";

import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { CircleX, Clock, ListChecks, LoaderCircle, TriangleAlert, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";

import { formatDate } from "@/components/contribute/dataset/MySubmissionsList";
import { ListFilter, ListSearch } from "@/components/list-controls";
import { ListPager } from "@/components/list-pager";
import { ListEmpty, ListError, ListNoMatches, ListSkeleton } from "@/components/list-states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBulkApprove } from "@/hooks/use-bulk-approve";
import { useListState } from "@/hooks/use-list-state";
import { usePagedList } from "@/hooks/use-paged-list";
import { fetchModerationQueue, fetchWholeModerationQueue } from "@/lib/dataset-submission/api";
import { STATUS_LABELS } from "@/lib/dataset-submission/constants";
import { approvalBlock } from "@/lib/dataset-submission/moderation";
import type { ModerationQueueItem, SubmissionStatus } from "@/lib/dataset-submission/types";
import { cn } from "@/lib/utils";

import { BulkApproveBar, BulkApproveResult } from "./BulkApprove";

const QUEUE_STATUSES = ["PENDING_REVIEW", "APPROVED", "IMPORT_FAILED"] as const;
/** How often the page refreshes while an import it shows is running. */
const IMPORT_POLL_MS = 15_000;

type Selection = ReadonlyMap<string, ModerationQueueItem>;
const NONE: Selection = new Map();

/** Moderator queue, with approval of one dataset (its page) or of many at once. */
export function ModerationQueue() {
  const t = useTranslations("datasetModeration");
  const tLists = useTranslations("datasetLists");
  const { data: session } = useSession();
  const token = session?.accessToken;
  const listId = useId();
  const { page, pageSize, pageSizes, filters, setPage, setPageSize, setFilters } = useListState({
    filters: { q: "", status: "all" },
  });
  const { q, status } = filters;
  const statusParam = status === "all" ? "" : status;

  const load = useCallback(
    () => fetchModerationQueue(token ?? "", { page, pageSize, search: q, status: statusParam }),
    [token, page, pageSize, q, statusParam],
  );
  const { rows, total, loading, error, reload } = usePagedList<ModerationQueueItem>(token ? load : null);

  // Selected rows are kept whole, so a selection can span pages.
  const [selection, setSelection] = useState<Selection>(NONE);
  const [selectingAll, setSelectingAll] = useState(false);
  const [selectNote, setSelectNote] = useState<"selectAllError" | "nothingSelectable" | null>(null);
  const { progress, result, run, stop, dismiss } = useBulkApprove(token);
  const locked = progress !== null || selectingAll;

  const importing = rows?.some((r) => r.status === "APPROVED") ?? false;
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    if (!importing || progress) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setRefreshing(true);
      void reload().finally(() => setRefreshing(false));
    }, IMPORT_POLL_MS);
    return () => window.clearInterval(id);
  }, [importing, progress, reload]);
  const busy = loading && !refreshing;

  // Rows hidden by a new filter must not stay selected unseen.
  function changeFilters(patch: Partial<typeof filters>) {
    setSelection(NONE);
    setSelectNote(null);
    setFilters(patch);
  }

  function toggle(items: ModerationQueueItem[], on: boolean) {
    setSelectNote(null);
    setSelection((prev) => {
      const next = new Map(prev);
      for (const item of items) {
        if (on) next.set(item.id, item);
        else next.delete(item.id);
      }
      return next;
    });
  }

  async function selectAll() {
    if (!token || locked) return;
    setSelectingAll(true);
    setSelectNote(null);
    try {
      const all = await fetchWholeModerationQueue(token, { search: q, status: statusParam });
      const open = all.filter((r) => approvalBlock(r) === null);
      setSelection(new Map(open.map((r) => [r.id, r])));
      if (open.length === 0) setSelectNote("nothingSelectable");
    } catch {
      setSelectNote("selectAllError");
    }
    setSelectingAll(false);
  }

  async function approveSelected() {
    const done = await run([...selection.values()]);
    if (!done) return;
    // What failed or was not tried stays selected, ready for another go.
    const left = [...done.failures.map((f) => f.item), ...done.skipped].filter((r) => approvalBlock(r) === null);
    setSelection(new Map(left.map((r) => [r.id, r])));
    await reload();
  }

  const selectable = (rows ?? []).filter((r) => approvalBlock(r) === null);
  const chosen = selectable.filter((r) => selection.has(r.id)).length;
  const pageState = chosen === 0 ? false : chosen === selectable.length ? true : "indeterminate";
  const own = (rows ?? []).filter((r) => approvalBlock(r) === "blockedOwn").length;
  const filtered = q !== "" || status !== "all";

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 md:p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </header>

      {filtered || total > 0 ? (
        <fieldset
          disabled={progress !== null}
          className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center"
        >
          <ListSearch value={q} onChange={(next) => changeFilters({ q: next })} label={tLists("search")} />
          <ListFilter
            label={t("statusFilter")}
            value={status}
            onChange={(next) => changeFilters({ status: next })}
            options={[
              { value: "all", label: t("anyStatus") },
              ...QUEUE_STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] })),
            ]}
            className="sm:w-60"
          />
          <Button
            type="button"
            variant="outline"
            className="h-11 sm:ml-auto"
            disabled={locked || !rows?.length}
            onClick={() => void selectAll()}
          >
            {selectingAll ? (
              <Spinner data-icon="inline-start" aria-hidden />
            ) : (
              <ListChecks data-icon="inline-start" aria-hidden />
            )}
            {selectingAll ? t("bulk.selectingAll") : t("bulk.selectAll")}
          </Button>
        </fieldset>
      ) : null}

      {selectNote ? (
        <p role="status" className="flex items-center gap-2 text-sm">
          <TriangleAlert className="size-4 shrink-0" aria-hidden />
          {t(`bulk.${selectNote}`)}
        </p>
      ) : null}
      {own > 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <UserRound className="size-4 shrink-0" aria-hidden />
          {t("bulk.ownNotice", { count: own })}
        </p>
      ) : null}
      {result ? <BulkApproveResult result={result} onDismiss={dismiss} /> : null}

      {error ? (
        <ListError message={t("loadError")} onRetry={() => void reload()} />
      ) : rows === null ? (
        <>
          <p className="sr-only">{t("loading")}</p>
          <ListSkeleton rows={8} />
        </>
      ) : rows.length > 0 ? (
        <div id={listId} aria-busy={busy} className={cn("border bg-card", busy && "opacity-60")}>
          <Table>
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead scope="col" className="w-11 p-0">
                  <SelectBox
                    label={t("bulk.selectPage")}
                    checked={pageState}
                    disabled={locked || selectable.length === 0}
                    onChange={() => toggle(selectable, pageState !== true)}
                  />
                </TableHead>
                <TableHead scope="col">{t("cols.title")}</TableHead>
                <TableHead scope="col" className="hidden md:table-cell">
                  {t("cols.contributor")}
                </TableHead>
                <TableHead scope="col" className="hidden md:table-cell">
                  {t("cols.submitted")}
                </TableHead>
                <TableHead scope="col" className="hidden text-right sm:table-cell">
                  {t("cols.records")}
                </TableHead>
                <TableHead scope="col" className="hidden sm:table-cell">
                  {t("cols.status")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const block = approvalBlock(r);
                const checked = selection.has(r.id);
                const records = (r.subject_count ?? 0).toLocaleString("en-US");
                return (
                  <TableRow key={r.id} data-state={checked ? "selected" : undefined}>
                    <TableCell className="w-11 p-0 align-top">
                      <SelectBox
                        label={
                          block
                            ? `${t("bulk.selectRow", { title: r.title })}. ${t(`bulk.${block}`)}`
                            : t("bulk.selectRow", { title: r.title })
                        }
                        hint={block ? t(`bulk.${block}`) : undefined}
                        checked={checked}
                        disabled={locked || block !== null}
                        onChange={() => toggle([r], !checked)}
                      />
                    </TableCell>
                    <TableCell className="py-3 align-top whitespace-normal">
                      <div className="flex min-w-0 flex-col gap-1">
                        <Link
                          href={`/moderation/${r.id}`}
                          className="font-medium break-words underline-offset-4 hover:underline"
                        >
                          {r.title}
                        </Link>
                        <span className="text-muted-foreground">{r.institution}</span>
                        <span className="text-muted-foreground md:hidden">
                          {r.contributor}, {formatDate(r.created_at)}
                        </span>
                        <span className="flex flex-col items-start gap-1 pt-1 sm:hidden">
                          <span className="tabular-nums">
                            {t("bulk.records", { count: r.subject_count ?? 0 })}
                          </span>
                          <QueueStatus item={r} />
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="hidden py-3 align-top md:table-cell">{r.contributor}</TableCell>
                    <TableCell className="hidden py-3 align-top md:table-cell">{formatDate(r.created_at)}</TableCell>
                    <TableCell className="hidden py-3 text-right align-top tabular-nums sm:table-cell">
                      {records}
                    </TableCell>
                    <TableCell className="hidden py-3 align-top whitespace-normal sm:table-cell">
                      <QueueStatus item={r} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : filtered ? (
        <ListNoMatches onClear={() => changeFilters({ q: "", status: "all" })} />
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
        busy={busy || progress !== null}
      />

      <BulkApproveBar
        selected={[...selection.values()]}
        progress={progress}
        onApprove={() => void approveSelected()}
        onClear={() => setSelection(NONE)}
        onStop={stop}
      />
    </div>
  );
}

interface SelectBoxProps {
  label: string;
  /** Shown on hover, e.g. why the row cannot be selected. */
  hint?: string;
  checked: boolean | "indeterminate";
  disabled: boolean;
  onChange: () => void;
}

/** A checkbox whose whole 44px cell is the target. */
function SelectBox({ label, hint, checked, disabled, onChange }: SelectBoxProps) {
  return (
    <label
      title={hint}
      className={cn("flex size-11 items-center justify-center", disabled ? "cursor-not-allowed" : "cursor-pointer")}
    >
      <Checkbox
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
        // The primitive draws a tick for "some"; show a dash instead.
        className="data-[state=indeterminate]:border-primary data-[state=indeterminate]:text-primary data-[state=indeterminate]:[&_svg]:hidden data-[state=indeterminate]:[&>span]:before:h-0.5 data-[state=indeterminate]:[&>span]:before:w-2 data-[state=indeterminate]:[&>span]:before:bg-current"
      />
    </label>
  );
}

const STATUS_ICONS: Partial<Record<SubmissionStatus, typeof Clock>> = {
  PENDING_REVIEW: Clock,
  APPROVED: LoaderCircle,
  IMPORT_FAILED: CircleX,
};

/** Status in words with an icon, then anything the moderator should know first. */
function QueueStatus({ item }: { item: ModerationQueueItem }) {
  const t = useTranslations("datasetModeration");
  const Icon = STATUS_ICONS[item.status];
  const failed = item.status === "IMPORT_FAILED";
  const warnings = [
    item.contains_sensitive ? t("flagSensitiveShort") : null,
    item.existing_count
      ? t("flagExistingCount", { count: item.existing_count })
      : item.needs_acknowledgement
        ? t("flagExistingUnchecked")
        : null,
  ].filter((w) => w !== null);
  return (
    <div className="flex flex-col items-start gap-1.5">
      <Badge variant="outline" className={cn(failed && "border-destructive text-destructive")}>
        {Icon ? <Icon aria-hidden /> : null}
        {STATUS_LABELS[item.status] ?? item.status}
      </Badge>
      {item.is_own ? (
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <UserRound className="size-4 shrink-0" aria-hidden />
          {t("bulk.yours")}
        </span>
      ) : null}
      {warnings.map((w) => (
        <span key={w} className="flex items-center gap-1.5">
          <TriangleAlert className="size-4 shrink-0 text-warning" aria-hidden />
          {w}
        </span>
      ))}
    </div>
  );
}
