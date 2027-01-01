"use client";

import {
  IconAlertTriangle,
  IconChevronRight,
  IconClock,
  IconExternalLink,
  IconFlag,
  IconInbox,
  IconKeyboard,
  IconRefresh,
  IconScale,
  IconSearch,
  IconSparkles,
  IconX,
  type Icon,
} from "@tabler/icons-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { AccessDenied } from "@/components/access-denied";
import { FilterChip } from "@/components/filter-chip";
import { HgIcon } from "@/components/hg-icon";
import { ListPager } from "@/components/list-pager";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useUserRoles } from "@/hooks/use-user-roles";
import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { dataApiPath, legacyDataApiPath } from "@/lib/api-paths";
import { formatDay } from "@/lib/contribution-stage";
import { recordIcon } from "@/lib/record-icon";
import { archivalSecondaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

import { personName, type QueueRow } from "./review-data";
import { RecordSignals, Wait } from "./review-parts";
import { PreviewSkeleton, ReviewPreview } from "./review-preview";
import {
  PAGE_SIZE,
  QUEUES,
  SORTS,
  queueApiQuery,
  readQueueView,
  recordHref,
  type Queue,
  type Sort,
} from "./review-queue-params";
import { ReviewShortcutsDialog } from "./review-shortcuts-dialog";
import { AssignedToMe } from "./support/assigned-to-me";
import { useReviewShortcuts, type ReviewShortcut } from "./use-review-shortcuts";

/** Room for the list and the preview side by side, beside the sidebar. */
const SPLIT_QUERY = "(min-width: 1280px)";
const SPLIT_GRID = "grid grid-cols-[minmax(22rem,5fr)_minmax(0,7fr)] items-start gap-5";

const QUEUE_ICON: Record<Queue, Icon> = {
  all: IconInbox,
  new_claims: IconSparkles,
  conflicts: IconScale,
  flagged: IconFlag,
  expiring: IconClock,
};

interface QueuePage {
  count: number;
  results: QueueRow[];
}

type QueueCounts = Partial<Record<Exclude<Queue, "all"> | "total", number>>;

function subscribeToSplit(onChange: () => void) {
  const query = window.matchMedia(SPLIT_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** True where a selected record is shown beside the list instead of on its own page. */
function useSplitView() {
  return useSyncExternalStore(
    subscribeToSplit,
    () => window.matchMedia(SPLIT_QUERY).matches,
    () => false,
  );
}

/** Placeholder rows with the same layout as queue rows, so nothing shifts on load. */
export function QueueSkeleton() {
  const t = useTranslations("reviewWorkspace");
  return (
    <div role="status" className="w-full">
      <span className="sr-only">{t("loading")}</span>
      <ul className="divide-y divide-border border border-border bg-card" aria-hidden="true">
        {["w-2/5", "w-3/5", "w-1/3", "w-1/2", "w-2/5", "w-1/4"].map((width, i) => (
          <li key={i} className="flex items-center gap-3 p-4">
            <Skeleton className="mx-3.5 size-4 shrink-0 motion-reduce:animate-none" />
            <Skeleton className="hidden size-11 shrink-0 motion-reduce:animate-none sm:block" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className={cn("h-4 motion-reduce:animate-none", width)} />
              <Skeleton className="h-3 w-56 max-w-full motion-reduce:animate-none" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface ReviewRowProps {
  row: QueueRow;
  href: string;
  /** Shown in the preview now. */
  active: boolean;
  split: boolean;
  selected: boolean;
  onToggle: () => void;
  onPreview: () => void;
}

function ReviewRow({ row, href, active, split, selected, onToggle, onPreview }: ReviewRowProps) {
  const locale = useLocale();
  const t = useTranslations("reviewWorkspace");
  const name = row.name || t("untitled");
  const person = row.contributor;
  const author = personName(person);
  const waiting = row.review_state === "waiting_on_contributor";
  const days = waiting ? undefined : row.days_in_review;

  return (
    <li
      data-review-row={row.entity_id}
      className={cn(
        "group relative flex scroll-mt-20 scroll-mb-4 items-start gap-2 py-3 pr-4 pl-1 transition-colors sm:gap-3 sm:pl-2",
        active ? "bg-secondary" : selected ? "bg-muted" : "hover:bg-muted/50",
      )}
    >
      {/* Sits above the row link; the label makes the whole 44px square clickable. */}
      <label className="relative z-10 flex size-11 shrink-0 cursor-pointer items-center justify-center">
        <Checkbox checked={selected} onCheckedChange={onToggle} aria-label={t("selectRow", { name })} />
      </label>
      <span
        aria-hidden
        className={cn(
          "hidden size-11 shrink-0 items-center justify-center border border-border text-secondary-foreground sm:flex",
          active ? "bg-card" : "bg-secondary",
        )}
      >
        <HgIcon name={recordIcon(row.record_type, row.category)} className="size-5" />
      </span>

      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="font-sans text-base font-medium leading-snug break-words text-foreground">
          <Link
            href={href}
            data-review-row-link
            aria-current={active ? "true" : undefined}
            onClick={(e) => {
              if (!split || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              onPreview();
            }}
            className={cn(
              "line-clamp-3 after:absolute after:inset-0 group-hover:text-primary focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring",
              active && "text-primary",
            )}
          >
            {name}
          </Link>
        </h2>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
          <span className="capitalize">{row.record_type || row.category || t("unknownType")}</span>
          {author ? <span className="break-all">{t("by", { author })}</span> : null}
          {!split && typeof person?.contributor_score === "number" ? (
            <span>{t("score", { score: person.contributor_score })}</span>
          ) : null}
          {!split && !waiting && row.state_since ? (
            <span>{t("submittedOn", { date: formatDay(locale, row.state_since) })}</span>
          ) : null}
          {waiting && row.state_since ? <span>{t("sentBackOn", { date: formatDay(locale, row.state_since) })}</span> : null}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {typeof days === "number" ? <Wait days={days} className={cn(!split && "lg:hidden")} /> : null}
          <RecordSignals
            {...row}
            flagCount={row.flag_count ?? 0}
            hasConflicts={Boolean(row.has_conflicts)}
            isFork={row.is_fork}
          />
        </div>
      </div>

      {typeof days === "number" && !split ? <Wait days={days} className="hidden self-center lg:inline-flex" /> : null}
      <IconChevronRight
        aria-hidden
        className={cn(
          "size-5 shrink-0 self-center transition-colors group-hover:text-primary",
          active ? "text-primary" : "text-muted-foreground",
        )}
      />
    </li>
  );
}

export function ReviewWorkspace() {
  const t = useTranslations("reviewWorkspace");
  const { data: session, status: sessionStatus } = useSession();
  const token = session?.accessToken;
  const roles = useUserRoles();
  // If the role lookup itself failed, ask the API: it is the authority.
  const allowed = roles.isReviewer || Boolean(roles.error);

  // The URL is the only copy of the filters, so refresh, Back and shared links work.
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const filters = useMemo(() => readQueueView(params), [params]);
  const { queue, sort, search, page } = filters;
  const requested = params.get("record");
  const split = useSplitView();

  const [draft, setDraft] = useState(search);
  const [result, setResult] = useState<{ view: string; data: QueuePage } | null>(null);
  const [counts, setCounts] = useState<QueueCounts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [reload, setReload] = useState(0);
  const [decidedThisWeek, setDecidedThisWeek] = useState<number | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const listRef = useRef<HTMLElement>(null);
  const rowsRef = useRef<HTMLUListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // Rows from another queue or search are never shown under the current one.
  const view = `${queue}|${search}`;
  const data = result?.view === view ? result.data : null;
  const rows = useMemo(() => data?.results ?? [], [data]);
  const pages = Math.max(1, Math.ceil((data?.count ?? 0) / PAGE_SIZE));
  // With nothing chosen yet the first record is shown, so the pane is never blank.
  const activeId = requested ?? (split ? (rows[0]?.entity_id ?? null) : null);

  const setQuery = (next: Record<string, string | null>, mode: "push" | "replace" = "replace") => {
    const query = new URLSearchParams(params.toString());
    query.delete("page");
    query.delete("record");
    for (const [key, value] of Object.entries(next)) {
      if (value) query.set(key, value);
      else query.delete(key);
    }
    const qs = query.toString();
    router[mode](qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  useEffect(() => setDraft(search), [search]);

  // Picks made in another view would be counted but could not be opened.
  useEffect(() => setSelected(new Set()), [queue, sort, search, page]);

  // Selecting is local: changing the address directly skips a server round trip
  // that holding down j would otherwise repeat for every row.
  const preview = (id: string) => {
    const query = new URLSearchParams(params.toString());
    query.set("record", id);
    window.history.replaceState(null, "", `${pathname}?${query}`);
  };
  const focusRow = (id: string) => {
    const row = [...(rowsRef.current?.children ?? [])].find(
      (el): el is HTMLElement => el instanceof HTMLElement && el.dataset.reviewRow === id,
    );
    row?.querySelector<HTMLElement>("[data-review-row-link]")?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  };

  // Coming back from a record returns to its row, once.
  const returnTo = useRef(requested);
  useEffect(() => {
    if (!returnTo.current || !rows.length) return;
    focusRow(returnTo.current);
    returnTo.current = null;
  }, [rows]);

  useEffect(() => {
    if (!token || !allowed) return;
    const controller = new AbortController();
    const query = queueApiQuery({ queue, sort, search, page });
    query.set("page", String(page));
    query.set("limit", String(PAGE_SIZE));

    setBusy(true);
    setError(null);
    apiFetchJson<QueuePage>(`${dataApiPath("review-queue")}/?${query}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: controller.signal,
    })
      .then((next) => {
        if (controller.signal.aborted) return;
        setResult({ view, data: next });
        setBusy(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(getApiErrorMessage(err, t("loadFailed")));
        setBusy(false);
      });
    return () => controller.abort();
  }, [token, allowed, queue, sort, search, page, view, reload, t]);

  useEffect(() => {
    if (!token || !allowed) return;
    let cancelled = false;
    apiFetchJson<QueueCounts>(`${dataApiPath("review-queue", "queue_counts")}/`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    })
      .then((next) => {
        if (!cancelled) setCounts(next);
      })
      .catch(() => {
        // The tabs work without counts; a stale number would mislead.
        if (!cancelled) setCounts(null);
      });
    apiFetchJson<{ resolved_this_week?: number }>(`${legacyDataApiPath("reviewer-dashboard")}/`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    })
      .then((next) => {
        if (!cancelled) setDecidedThisWeek(next.resolved_this_week ?? null);
      })
      .catch(() => {
        // A quiet extra: the queue does not depend on it.
        if (!cancelled) setDecidedThisWeek(null);
      });
    return () => {
      cancelled = true;
    };
  }, [token, allowed, reload]);

  // Reviewing the last record on the last page leaves that page empty: step back.
  const pastEnd = !busy && data !== null && data.count > 0 && page > pages;
  useEffect(() => {
    if (!pastEnd) return;
    const query = new URLSearchParams(params.toString());
    if (pages > 1) query.set("page", String(pages));
    else query.delete("page");
    router.replace(`${pathname}?${query}`, { scroll: false });
  }, [pastEnd, pages, params, pathname, router]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const focusedRowId = () =>
    document.activeElement?.closest<HTMLElement>("[data-review-row]")?.dataset.reviewRow ?? null;

  const runShortcut = (command: ReviewShortcut) => {
    if (command === "help") return setHelpOpen(true);
    if (command === "search") {
      searchRef.current?.focus();
      searchRef.current?.select();
      return;
    }
    const currentId = focusedRowId() ?? activeId;
    const index = rows.findIndex((r) => r.entity_id === currentId);
    if (command === "open") {
      if (currentId) router.push(recordHref(currentId, filters));
      return;
    }
    if (command === "select") {
      if (index >= 0) toggle(rows[index].entity_id);
      return;
    }
    // From nowhere, j starts at the top. The record already in the preview counts
    // as the current one.
    const target = index < 0 ? rows[0] : rows[index + (command === "next" ? 1 : -1)];
    if (!target) return;
    if (split) preview(target.entity_id);
    focusRow(target.entity_id);
  };
  const shortcuts = useReviewShortcuts(listRef, runShortcut);

  if (sessionStatus === "unauthenticated") {
    return (
      <section className="mx-auto max-w-lg space-y-3 p-8 text-center">
        <h1 className="font-serif text-3xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("signIn")}</p>
        <Button asChild variant="outline" className={cn(archivalSecondaryButton, "h-11 px-5")}>
          <Link href="/auth/login?callbackUrl=/review">{t("signInAction")}</Link>
        </Button>
      </section>
    );
  }
  if (sessionStatus === "authenticated" && !roles.isLoading && !allowed) {
    return <AccessDenied requiredRole="reviewer" userEmail={session?.user?.email} />;
  }

  const chosen = rows.filter((r) => selected.has(r.entity_id));
  const allChosen = rows.length > 0 && chosen.length === rows.length;
  const setChosen = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  const openChosen = () => {
    const blocked = chosen.filter((r) => {
      // "noopener" would always return null and hide a blocked pop-up, so cut the link here.
      const tab = window.open(recordHref(r.entity_id, filters), "_blank");
      if (tab) tab.opener = null;
      return !tab;
    });
    // Whatever was blocked stays selected, ready for another try.
    setSelected(new Set(blocked.map((r) => r.entity_id)));
    if (blocked.length) toast.warning(t("tabsBlocked", { count: blocked.length }));
  };

  const goToPage = (next: number) => {
    setQuery({ page: next > 1 ? String(next) : null }, "push");
    listRef.current?.scrollIntoView({ block: "start" });
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 pb-16 xl:max-w-[100rem]">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 pt-2">
        <div className="max-w-2xl">
          <h1 className="font-serif text-4xl leading-tight font-semibold tracking-tight text-balance">
            {t("title")}
          </h1>
          <p className="mt-1 text-base text-pretty text-muted-foreground">
            {t("lead")}
            {decidedThisWeek ? ` ${t("progress", { count: decidedThisWeek })}` : null}
          </p>
        </div>
        <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          className={cn(archivalSecondaryButton, "hidden h-11 gap-2 px-4 md:inline-flex")}
          onClick={() => setHelpOpen(true)}
        >
          <IconKeyboard aria-hidden className="size-4" />
          {t("shortcuts.button")}
        </Button>
        <Button
          type="button"
          variant="outline"
          className={cn(archivalSecondaryButton, "h-11 gap-2 px-5")}
          onClick={() => setReload((n) => n + 1)}
          disabled={busy}
        >
          <IconRefresh aria-hidden className={cn("size-4", busy && "animate-spin motion-reduce:animate-none")} />
          {t("refresh")}
        </Button>
        </div>
      </header>
      <ReviewShortcutsDialog
        open={helpOpen}
        onOpenChange={setHelpOpen}
        enabled={shortcuts.enabled}
        onEnabledChange={shortcuts.setEnabled}
      />

      <AssignedToMe />

      <div role="group" aria-label={t("queues.label")} className="flex flex-wrap gap-2">
        {QUEUES.map((q) => {
          return (
            <FilterChip
              key={q}
              icon={QUEUE_ICON[q]}
              active={queue === q}
              count={counts?.[q === "all" ? "total" : q]}
              onClick={() => setQuery({ queue_type: q === "all" ? null : q })}
            >
              {t(`queues.${q}`)}
            </FilterChip>
          );
        })}
      </div>

      <div className="flex flex-col gap-3 lg:flex-row">
        <form
          role="search"
          className="flex flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery({ search: draft.trim() || null });
          }}
        >
          <div className="relative flex-1">
            <IconSearch
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              ref={searchRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchPlaceholder")}
              className="h-11 bg-card pr-11 pl-9"
            />
            {draft ? (
              <button
                type="button"
                aria-label={t("clearSearch")}
                onClick={() => {
                  setDraft("");
                  if (search) setQuery({ search: null });
                }}
                className="absolute top-0 right-0 flex size-11 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <IconX aria-hidden className="size-4" />
              </button>
            ) : null}
          </div>
          <Button type="submit" variant="outline" className={cn(archivalSecondaryButton, "h-11 px-5")}>
            {t("search")}
          </Button>
        </form>
        <Select value={sort} onValueChange={(v) => setQuery({ sort: v === "priority" ? null : v })}>
          <SelectTrigger aria-label={t("sort.label")} className="w-full bg-card data-[size=default]:h-11 lg:w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(SORTS) as Sort[]).map((s) => (
              <SelectItem key={s} value={s}>
                {t(`sort.${s}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <section ref={listRef} aria-label={t("listLabel")} aria-busy={busy} className="scroll-mt-24 space-y-4">
        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 border border-destructive/40 bg-destructive/5 p-5"
          >
            <p className="flex items-center gap-2 text-sm text-foreground">
              <IconAlertTriangle aria-hidden className="size-5 shrink-0 text-destructive" />
              {error}
            </p>
            <Button type="button" size="sm" variant="outline" onClick={() => setReload((n) => n + 1)}>
              {t("tryAgain")}
            </Button>
          </div>
        ) : null}

        {data === null || pastEnd ? (
          error ? null : (
            <div className={cn(split && SPLIT_GRID)}>
              <QueueSkeleton />
              {split ? <PreviewSkeleton /> : null}
            </div>
          )
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 border border-dashed border-border bg-card px-6 py-14 text-center">
            <span className="flex size-14 items-center justify-center border border-border bg-secondary text-secondary-foreground">
              <HgIcon name={search ? "search" : "heritage-site"} className="size-7" />
            </span>
            <h2 className="font-serif text-2xl font-semibold">
              {search ? t("noMatchTitle") : t("emptyTitle")}
            </h2>
            <p className="max-w-md text-pretty text-muted-foreground">
              {search ? t("noMatchBody", { search }) : t(`emptyBody.${queue}`)}
            </p>
            {search || queue !== "all" ? (
              <Button
                type="button"
                variant="outline"
                className={cn(archivalSecondaryButton, "h-11 px-5")}
                onClick={() => setQuery({ search: null, queue_type: search ? queue : null })}
              >
                {search ? t("clearSearch") : t("showAll")}
              </Button>
            ) : null}
          </div>
        ) : (
          <div className={cn(split && SPLIT_GRID)}>
          <div className={cn("min-w-0 transition-opacity", busy && "opacity-60")}>
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 border border-b-0 border-border bg-muted/50 py-1.5 pr-4 pl-1 sm:pl-2">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                <span className="flex w-11 justify-center">
                  <Checkbox
                    checked={allChosen ? true : chosen.length > 0 ? "indeterminate" : false}
                    onCheckedChange={() => setChosen(rows.map((r) => r.entity_id), !allChosen)}
                  />
                </span>
                {chosen.length ? t("selected", { count: chosen.length }) : t("selectPage")}
              </label>
              {chosen.length ? (
                <Button type="button" variant="outline" size="sm" className="h-9 gap-2" onClick={openChosen}>
                  <IconExternalLink aria-hidden className="size-4" />
                  {t("openTabs")}
                </Button>
              ) : (
                <p role="status" className="text-sm text-muted-foreground tabular-nums">
                  {t("total", { count: data.count })}
                </p>
              )}
            </div>
            <ul ref={rowsRef} className="divide-y divide-border border border-border bg-card">
              {rows.map((row) => (
                <ReviewRow
                  key={row.entity_id}
                  row={row}
                  href={recordHref(row.entity_id, filters)}
                  active={row.entity_id === activeId}
                  split={split}
                  selected={selected.has(row.entity_id)}
                  onToggle={() => toggle(row.entity_id)}
                  onPreview={() => preview(row.entity_id)}
                />
              ))}
            </ul>
            <ListPager
              page={page}
              onPage={goToPage}
              total={data.count}
              pageSize={PAGE_SIZE}
              busy={busy}
            />
          </div>
          {split && activeId ? (
            <ReviewPreview
              id={activeId}
              row={rows.find((r) => r.entity_id === activeId)}
              token={token}
              href={recordHref(activeId, filters)}
            />
          ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
