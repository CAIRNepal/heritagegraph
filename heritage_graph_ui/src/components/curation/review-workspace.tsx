"use client";

import {
  IconAlertTriangle,
  IconChevronRight,
  IconClock,
  IconExternalLink,
  IconFlag,
  IconInbox,
  IconPencil,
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
import { useEffect, useMemo, useRef, useState } from "react";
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
import { getPublicApiUrl } from "@/lib/api-base";
import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { TONE_CLASS, formatDay, type StageTone } from "@/lib/contribution-stage";
import { recordIcon } from "@/lib/record-icon";
import { archivalSecondaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;
/** Matches the backend's cutoff for the "expiring" queue. */
const LONG_WAIT_DAYS = 14;

const QUEUES = ["all", "new_claims", "conflicts", "flagged", "expiring"] as const;
type Queue = (typeof QUEUES)[number];

const QUEUE_ICON: Record<Queue, Icon> = {
  all: IconInbox,
  new_claims: IconSparkles,
  conflicts: IconScale,
  flagged: IconFlag,
  expiring: IconClock,
};

const SORTS = {
  priority: "-triage_priority",
  oldest: "created_at",
  newest: "-created_at",
  updated: "-updated_at",
} as const;
type Sort = keyof typeof SORTS;

interface QueueRow {
  entity_id: string;
  name: string;
  category?: string;
  record_type?: string | null;
  status?: string;
  created_at?: string;
  contributor?: {
    username?: string;
    first_name?: string;
    last_name?: string;
    contributor_score?: number;
  } | null;
  days_in_review?: number;
  flag_count?: number;
  has_conflicts?: boolean;
}

interface QueuePage {
  count: number;
  results: QueueRow[];
}

type QueueCounts = Partial<Record<Exclude<Queue, "all"> | "total", number>>;

function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/** Placeholder rows with the same layout as queue rows, so nothing shifts on load. */
export function QueueSkeleton() {
  const t = useTranslations("reviewWorkspace");
  return (
    <div role="status" className="mx-auto w-full max-w-5xl">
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

function Signal({ icon: SignalIcon, tone, children }: { icon: Icon; tone: StageTone; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1.5 border px-2 text-xs font-medium whitespace-nowrap",
        TONE_CLASS[tone],
      )}
    >
      <SignalIcon aria-hidden className="size-3.5" />
      {children}
    </span>
  );
}

interface ReviewRowProps {
  row: QueueRow;
  selected: boolean;
  onToggle: () => void;
}

function ReviewRow({ row, selected, onToggle }: ReviewRowProps) {
  const locale = useLocale();
  const t = useTranslations("reviewWorkspace");
  const name = row.name || t("untitled");
  const person = row.contributor;
  const author = [person?.first_name, person?.last_name].filter(Boolean).join(" ") || person?.username;
  const days = row.status === "pending_review" ? row.days_in_review : undefined;
  const flags = row.flag_count ?? 0;

  return (
    <li
      className={cn(
        "group relative flex items-start gap-3 p-4 transition-colors sm:items-center",
        selected ? "bg-secondary/60" : "hover:bg-muted/50",
      )}
    >
      {/* Sits above the row link; the label makes the whole 44px square clickable. */}
      <label className="relative z-10 flex size-11 shrink-0 cursor-pointer items-center justify-center">
        <Checkbox checked={selected} onCheckedChange={onToggle} aria-label={t("selectRow", { name })} />
      </label>
      <span
        aria-hidden
        className="hidden size-11 shrink-0 items-center justify-center border border-border bg-secondary text-secondary-foreground sm:flex"
      >
        <HgIcon name={recordIcon(row.record_type, row.category)} className="size-5" />
      </span>

      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="font-sans text-base font-medium leading-snug break-words text-foreground">
          <Link
            href={`/curation/review/${row.entity_id}`}
            className="after:absolute after:inset-0 group-hover:text-primary focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
          >
            {name}
          </Link>
        </h2>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span className="capitalize">{row.record_type || row.category || t("unknownType")}</span>
          {author ? <span>{t("by", { author })}</span> : null}
          {typeof person?.contributor_score === "number" ? (
            <span>{t("score", { score: person.contributor_score })}</span>
          ) : null}
          {row.created_at ? <span>{t("submittedOn", { date: formatDay(locale, row.created_at) })}</span> : null}
        </p>
        {row.has_conflicts || flags > 0 || row.status === "pending_revision" ? (
          <p className="flex flex-wrap gap-2 pt-1">
            {row.has_conflicts ? (
              <Signal icon={IconAlertTriangle} tone="danger">
                {t("conflict")}
              </Signal>
            ) : null}
            {flags > 0 ? (
              <Signal icon={IconFlag} tone="action">
                {t("flags", { count: flags })}
              </Signal>
            ) : null}
            {row.status === "pending_revision" ? (
              <Signal icon={IconPencil} tone="neutral">
                {t("revisionPending")}
              </Signal>
            ) : null}
          </p>
        ) : null}
        {typeof days === "number" ? <Wait days={days} className="sm:hidden" /> : null}
      </div>

      {typeof days === "number" ? <Wait days={days} className="hidden sm:inline-flex" /> : null}
      <IconChevronRight
        aria-hidden
        className="mt-3 size-5 shrink-0 text-muted-foreground transition-colors group-hover:text-primary sm:mt-0"
      />
    </li>
  );
}

function Wait({ days, className }: { days: number; className?: string }) {
  const t = useTranslations("reviewWorkspace");
  const long = days >= LONG_WAIT_DAYS;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-sm tabular-nums",
        long ? "font-medium text-warning" : "text-muted-foreground",
        className,
      )}
    >
      <IconClock aria-hidden className="size-4" />
      {t("waiting", { days })}
    </span>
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
  const queue = oneOf(params.get("queue_type"), QUEUES, "all");
  const sort = oneOf(params.get("sort"), Object.keys(SORTS) as Sort[], "priority");
  const search = (params.get("search") ?? "").trim();
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);

  const [draft, setDraft] = useState(search);
  const [result, setResult] = useState<{ view: string; data: QueuePage } | null>(null);
  const [counts, setCounts] = useState<QueueCounts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const listRef = useRef<HTMLElement>(null);

  // Rows from another queue or search are never shown under the current one.
  const view = `${queue}|${search}`;
  const data = result?.view === view ? result.data : null;
  const rows = useMemo(() => data?.results ?? [], [data]);
  const pages = Math.max(1, Math.ceil((data?.count ?? 0) / PAGE_SIZE));

  const setQuery = (next: Record<string, string | null>, mode: "push" | "replace" = "replace") => {
    const query = new URLSearchParams(params.toString());
    query.delete("page");
    for (const [key, value] of Object.entries(next)) {
      if (value) query.set(key, value);
      else query.delete(key);
    }
    const qs = query.toString();
    router[mode](qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  useEffect(() => setDraft(search), [search]);

  useEffect(() => {
    if (!token || !allowed) return;
    const controller = new AbortController();
    const query = new URLSearchParams({
      page: String(page),
      limit: String(PAGE_SIZE),
      ordering: SORTS[sort],
    });
    if (queue !== "all") query.set("queue_type", queue);
    if (search) query.set("search", search);

    setBusy(true);
    setError(null);
    apiFetchJson<QueuePage>(`${getPublicApiUrl()}/api/v1/data/review-queue/?${query}`, {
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
    apiFetchJson<QueueCounts>(`${getPublicApiUrl()}/api/v1/data/review-queue/queue_counts/`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    })
      .then((next) => {
        if (!cancelled) setCounts(next);
      })
      .catch(() => {
        // The tabs work without counts; a stale number would mislead.
        if (!cancelled) setCounts(null);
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
      const tab = window.open(`/curation/review/${r.entity_id}`, "_blank");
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
    <div className="mx-auto w-full max-w-5xl space-y-6 pb-16">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 pt-2">
        <div className="max-w-2xl">
          <h1 className="font-serif text-4xl leading-tight font-semibold tracking-tight text-balance">
            {t("title")}
          </h1>
          <p className="mt-2 text-base text-pretty text-muted-foreground">{t("lead")}</p>
        </div>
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
      </header>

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

      <div className="flex flex-col gap-3 sm:flex-row">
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
          <SelectTrigger aria-label={t("sort.label")} className="w-full bg-card data-[size=default]:h-11 sm:w-56">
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
            <QueueSkeleton />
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
          <div className={cn("transition-opacity", busy && "opacity-60")}>
            <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 border border-b-0 border-border bg-muted/50 px-4 py-1.5">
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
            <ul className="divide-y divide-border border border-border bg-card">
              {rows.map((row) => (
                <ReviewRow
                  key={row.entity_id}
                  row={row}
                  selected={selected.has(row.entity_id)}
                  onToggle={() => setChosen([row.entity_id], !selected.has(row.entity_id))}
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
        )}
      </section>
    </div>
  );
}
