"use client";

import {
  ChevronRight,
  ClipboardList,
  FileText,
  MessageSquare,
  Search,
  Shield,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";

import { HgIcon, type HgIconName } from "@/components/hg-icon";
import { ListPager } from "@/components/list-pager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useFormat } from "@/hooks/use-format";
import { useUserRoles } from "@/hooks/use-user-roles";
import { getApiErrorMessage } from "@/lib/api-client";
import { TONE_CLASS, formatDay, type StageTone } from "@/lib/contribution-stage";
import {
  ACTIVITY_TYPES,
  PROFILE_PAGE_SIZE,
  STATUSES,
  VERDICTS,
  loadProfileList,
  type ProfileListPage,
  type ProfileListScope,
  type ProfileRow,
  type ProfileSort,
} from "@/lib/profile-lists";
import { recordIcon } from "@/lib/record-icon";
import { PROFILE_TABS, clearTrail, readTrail, saveTrail, type ProfileTab } from "@/lib/return-trail";
import { archivalSecondaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

const TAB_ICON: Record<ProfileTab, LucideIcon> = {
  contributions: FileText,
  reviews: Shield,
  comments: MessageSquare,
  activity: ClipboardList,
};

const FILTER_VALUES: Partial<Record<ProfileTab, readonly string[]>> = {
  contributions: STATUSES,
  reviews: VERDICTS,
  activity: ACTIVITY_TYPES,
};

/** Tone for a record status, review decision or activity type. */
const TONES: Record<string, StageTone> = {
  accepted: "success",
  accept: "success",
  accept_with_edits: "success",
  conflict_resolved: "success",
  pending_review: "pending",
  escalate: "pending",
  escalated: "pending",
  pending_revision: "action",
  request_changes: "action",
  changes_requested: "action",
  flagged: "action",
  rejected: "danger",
  reject: "danger",
};

const known = <T extends string>(value: string, list: readonly T[]): value is T => list.includes(value as T);
const words = (value: string) => value.replace(/_/g, " ");

interface RowView {
  key: string;
  title: string;
  icon: HgIconName;
  href?: string;
  recordId?: string;
  chip?: { label: string; tone: StageTone };
  meta?: string;
  text?: string | null;
}

function useRowView(tab: ProfileTab, isOwn: boolean) {
  const t = useTranslations("profileTabs");
  return (row: ProfileRow): RowView => {
    const chip = (value: string, label: string) => ({ label, tone: TONES[value] ?? ("neutral" as const) });
    const recordId = row.entity_id;
    const base = {
      title: row.name || row.entity_name || t("unnamed"),
      recordId,
      href: recordId ? `/knowledge/entity/view/${recordId}` : undefined,
    };
    switch (tab) {
      case "contributions": {
        const status = row.status ?? "";
        return {
          ...base,
          key: recordId ?? row.created_at,
          // Unpublished work opens where its owner can follow and edit it.
          href: isOwn && status !== "accepted" ? `/contribute/my-contributions/entity/${recordId}` : base.href,
          icon: recordIcon(null, row.category),
          chip: status ? chip(status, known(status, STATUSES) ? t(`statuses.${status}`) : words(status)) : undefined,
          meta: row.category ? words(row.category) : undefined,
        };
      }
      case "reviews": {
        const verdict = row.verdict ?? "";
        return {
          ...base,
          key: row.id ?? row.created_at,
          icon: "provenance",
          chip: chip(verdict, known(verdict, VERDICTS) ? t(`verdicts.${verdict}`) : words(verdict)),
        };
      }
      case "comments":
        return { ...base, key: row.comment_id ?? row.created_at, icon: "oral-history", text: row.comment };
      case "activity": {
        const type = row.activity_type ?? "";
        const typeLabel = known(type, ACTIVITY_TYPES) ? t(`activityTypes.${type}`) : words(type);
        const shared = { key: row.activity_id ?? row.created_at, text: row.comment };
        if (row.kind === "dataset" && row.submission_id) {
          return {
            ...shared,
            title: t("dataset", { name: row.entity_name || t("unnamed") }),
            recordId: row.submission_id,
            href: isOwn ? `/contribute/dataset/${row.submission_id}` : `/moderation/${row.submission_id}`,
            icon: "datasets",
            chip: chip(type, row.dataset_status_label ?? typeLabel),
          };
        }
        return { ...base, ...shared, icon: "history", chip: chip(type, typeLabel) };
      }
    }
  };
}

interface RowProps {
  view: RowView;
  date: string;
  highlighted: boolean;
  onOpen: (view: RowView) => void;
}

function Row({ view, date, highlighted, onOpen }: RowProps) {
  const locale = useLocale();
  const open = (e: MouseEvent) => {
    // A new tab keeps this list open, so it needs no way back.
    if (!e.metaKey && !e.ctrlKey && !e.shiftKey) onOpen(view);
  };
  return (
    <li
      data-row={view.key}
      className={cn(
        "group relative flex items-start gap-3 p-4 transition-colors",
        highlighted ? "bg-secondary/60" : view.href && "hover:bg-muted/50",
      )}
    >
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center border border-border bg-secondary text-secondary-foreground"
      >
        <HgIcon name={view.icon} className="size-5" />
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <h3 className="font-sans text-base leading-snug font-medium text-foreground [overflow-wrap:anywhere]">
          {view.href ? (
            <Link
              href={view.href}
              onClick={open}
              className="after:absolute after:inset-0 group-hover:text-primary focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
            >
              {view.title}
            </Link>
          ) : (
            view.title
          )}
        </h3>
        {view.text ? (
          <p className="line-clamp-3 text-sm text-foreground [overflow-wrap:anywhere]">{view.text}</p>
        ) : null}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
          {view.chip ? (
            <span className={cn("inline-flex min-h-6 items-center border px-2 text-xs font-medium", TONE_CLASS[view.chip.tone])}>
              {view.chip.label}
            </span>
          ) : null}
          {view.meta ? <span className="capitalize">{view.meta}</span> : null}
          <time dateTime={date}>{formatDay(locale, date)}</time>
        </p>
      </div>
      {view.href ? (
        <ChevronRight aria-hidden className="mt-2.5 size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
      ) : null}
    </li>
  );
}

function RowsSkeleton() {
  const t = useTranslations("profileTabs");
  return (
    <div role="status" className="divide-y divide-border border border-border">
      <span className="sr-only">{t("loading")}</span>
      {["w-1/2", "w-2/3", "w-2/5", "w-1/2"].map((width, i) => (
        <div key={i} aria-hidden className="flex gap-3 p-4">
          <Skeleton className="size-10 shrink-0 motion-reduce:animate-none" />
          <div className="flex-1 space-y-2.5">
            <Skeleton className={cn("h-4 motion-reduce:animate-none", width)} />
            <Skeleton className="h-4 w-40 max-w-full motion-reduce:animate-none" />
          </div>
        </div>
      ))}
    </div>
  );
}

function SearchBox({ value, placeholder, onSearch }: { value: string; placeholder: string; onSearch: (value: string | null) => void }) {
  const t = useTranslations("profileTabs");
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <form
      role="search"
      className="flex min-w-0 flex-1 basis-full gap-2 @2xl:basis-64"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(draft.trim() || null);
      }}
    >
      <div className="relative min-w-0 flex-1">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          className="h-11 bg-card pr-11"
        />
        {draft ? (
          <button
            type="button"
            aria-label={t("clearSearch")}
            onClick={() => {
              setDraft("");
              if (value) onSearch(null);
            }}
            className="absolute top-0 right-0 flex size-11 items-center justify-center text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          >
            <X aria-hidden className="size-4" />
          </button>
        ) : null}
      </div>
      <Button type="submit" variant="outline" size="icon" aria-label={t("search")} className={cn(archivalSecondaryButton, "size-11 shrink-0")}>
        <Search aria-hidden className="size-4" />
      </Button>
    </form>
  );
}

/** How many rows each tab holds, before any filter. A count that fails to load is left out. */
function useTabCounts(scope: ProfileListScope) {
  const [counts, setCounts] = useState<Partial<Record<ProfileTab, number>>>({});
  useEffect(() => {
    const controller = new AbortController();
    for (const tab of PROFILE_TABS) {
      loadProfileList({ tab, page: 1, pageSize: 1 }, scope, controller.signal)
        .then(({ count }) => {
          if (!controller.signal.aborted) setCounts((prev) => ({ ...prev, [tab]: count }));
        })
        .catch(() => {
          // The list itself reports the failure.
        });
    }
    return () => controller.abort();
  }, [scope]);
  return counts;
}

interface ProfileTabsProps {
  userId: string;
  username: string;
  /** Shown on the way back from a record; the username when absent. */
  displayName?: string;
  /** Sent with every request, so a viewer sees exactly what the API lets them see. */
  accessToken?: string;
  isOwn?: boolean;
}

/**
 * A person's contributions, reviews, comments and activity. Shared by the public
 * profile and the admin view. The tab, page, search, filter and sort live in the
 * URL, so refresh, Back and shared links all land on the same list.
 */
export function ProfileTabs({
  userId,
  username,
  displayName,
  accessToken,
  isOwn = false,
}: ProfileTabsProps) {
  const t = useTranslations("profileTabs");
  const { number } = useFormat();
  const router = useRouter();
  // Only the owner and staff are sent unpublished work, so only they can filter by status.
  const { isStaff } = useUserRoles();
  const showStatusFilter = isOwn || isStaff;
  const pathname = usePathname() ?? "";
  const params = useSearchParams();
  const rootRef = useRef<HTMLDivElement>(null);
  const name = displayName || username;

  const tabParam = params.get("tab") ?? "";
  const tab: ProfileTab = known(tabParam, PROFILE_TABS) ? tabParam : "contributions";
  const search = tab === "activity" ? "" : (params.get("q") ?? "").trim();
  const options = tab === "contributions" && !showStatusFilter ? undefined : FILTER_VALUES[tab];
  const filterParam = params.get("filter") ?? "";
  const filter = options?.includes(filterParam) ? filterParam : "";
  const sorts = tab === "activity" ? [] : tab === "contributions" ? (["newest", "oldest", "name"] as const) : (["newest", "oldest"] as const);
  const sortParam = params.get("sort") ?? "";
  const sort: ProfileSort = known(sortParam, sorts as readonly ProfileSort[]) ? sortParam : "newest";
  const page = Math.max(1, Math.floor(Number(params.get("page"))) || 1);
  const here = params.toString() ? `${pathname}?${params}` : pathname;

  const scope = useMemo<ProfileListScope>(
    () => ({
      userId,
      username,
      isOwn,
      signedIn: Boolean(accessToken),
      headers: { Accept: "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    }),
    [userId, username, isOwn, accessToken],
  );
  const counts = useTabCounts(scope);

  const [list, setList] = useState<{ tab: ProfileTab; data: ProfileListPage | null; error: string | null; busy: boolean }>({
    tab,
    data: null,
    error: null,
    busy: true,
  });
  const [attempt, setAttempt] = useState(0);
  const fallback = t("loadFailed");
  useEffect(() => {
    const controller = new AbortController();
    // Keep the current rows on screen while the next page of the same tab loads.
    setList((prev) => ({ tab, data: prev.tab === tab ? prev.data : null, error: null, busy: true }));
    loadProfileList({ tab, page, search, filter, sort }, scope, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setList({ tab, data, error: null, busy: false });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setList({ tab, data: null, error: getApiErrorMessage(err, fallback), busy: false });
      });
    return () => controller.abort();
  }, [tab, page, search, filter, sort, scope, fallback, attempt]);

  const hrefWith = useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) next.delete(key);
        else next.set(key, value);
      }
      const query = next.toString();
      return query ? `${pathname}?${query}` : pathname;
    },
    [params, pathname],
  );
  /** Any change to what is listed starts again from page 1. */
  const change = (changes: Record<string, string | null>) =>
    router.push(hrefWith({ page: null, ...changes }), { scroll: false });
  const tabHref = (key: ProfileTab) =>
    hrefWith({ tab: key === "contributions" ? null : key, page: null, q: null, filter: null, sort: null });

  // `list` still holds the previous tab's rows for the one render before the effect runs.
  const data = list.tab === tab ? list.data : null;
  const total = data?.count ?? 0;
  const pages = Math.ceil(total / PROFILE_PAGE_SIZE);

  // An old link can point past the end; go to the last page that exists.
  useEffect(() => {
    if (!list.busy && pages > 0 && page > pages) {
      router.replace(hrefWith({ page: pages > 1 ? String(pages) : null }), { scroll: false });
    }
  }, [list.busy, pages, page, router, hrefWith]);

  // Coming back from a record: show the row it was opened from.
  const [returnedTo, setReturnedTo] = useState<string | null>(null);
  useEffect(() => {
    if (!data) return;
    const trail = readTrail();
    if (!trail || trail.href !== here) return;
    const row = [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])].find(
      (el) => el.dataset.row === trail.rowKey,
    );
    if (!row) return;
    clearTrail();
    setReturnedTo(trail.rowKey);
    row.scrollIntoView({ block: "center" });
    row.querySelector("a")?.focus({ preventScroll: true });
  }, [data, here]);

  const openRow = (view: RowView) => {
    if (view.recordId) saveTrail({ href: here, name, tab, recordId: view.recordId, rowKey: view.key });
  };
  const goToPage = (target: number) => {
    router.push(hrefWith({ page: target > 1 ? String(target) : null }), { scroll: false });
    rootRef.current?.scrollIntoView({ block: "start" });
  };

  const toView = useRowView(tab, isOwn);
  const filtered = Boolean(search || filter);
  const clearFilters = () => change({ q: null, filter: null });
  const optionLabel = (value: string) =>
    known(value, STATUSES) && tab === "contributions"
      ? t(`statuses.${value}`)
      : known(value, VERDICTS)
        ? t(`verdicts.${value}`)
        : known(value, ACTIVITY_TYPES)
          ? t(`activityTypes.${value}`)
          : words(value);
  const showTools = filtered || total > 0;

  return (
    <div ref={rootRef} className="@container scroll-mt-24 space-y-4">
      <nav aria-label={t("nav", { name })} className="border-b border-border">
        <ul className="grid grid-cols-4">
          {PROFILE_TABS.map((key) => {
            const TabIcon = TAB_ICON[key];
            const active = key === tab;
            return (
              <li key={key} className="min-w-0">
                <Link
                  href={tabHref(key)}
                  scroll={false}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "-mb-px flex min-h-14 flex-col items-center justify-center gap-1 border-b-2 px-1 py-2 text-center text-xs transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring @lg:text-sm @2xl:min-h-12 @2xl:flex-row @2xl:gap-2",
                    active
                      ? "border-primary font-medium text-foreground"
                      : "border-transparent text-muted-foreground hover:border-border hover:text-foreground",
                  )}
                >
                  <TabIcon aria-hidden className={cn("size-4 shrink-0", active && "text-primary")} />
                  <span className="max-w-full">{t(`tabs.${key}`)}</span>
                  <span className="min-h-4 text-xs text-muted-foreground tabular-nums">
                    {counts[key] === undefined ? "" : number(counts[key])}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {showTools ? (
        <div className="flex flex-wrap gap-3">
          {tab !== "activity" ? (
            <SearchBox key={tab} value={search} placeholder={t(`searchPlaceholder.${tab}`)} onSearch={(q) => change({ q })} />
          ) : null}
          {options && tab !== "comments" ? (
            <Select value={filter || "all"} onValueChange={(v) => change({ filter: v === "all" ? null : v })}>
              <SelectTrigger aria-label={t(`filter.${tab}`)} className="min-w-0 flex-1 basis-28 bg-card data-[size=default]:h-11 @2xl:max-w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t(`filter.all.${tab}`)}</SelectItem>
                {options.map((value) => (
                  <SelectItem key={value} value={value}>
                    {optionLabel(value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          {sorts.length > 0 ? (
            <Select value={sort} onValueChange={(v) => change({ sort: v === "newest" ? null : v })}>
              <SelectTrigger aria-label={t("sort.label")} className="min-w-0 flex-1 basis-28 bg-card data-[size=default]:h-11 @2xl:max-w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sorts.map((s) => (
                  <SelectItem key={s} value={s}>
                    {t(`sort.${s}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
      ) : null}

      {list.error && list.tab === tab ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border border-destructive/40 bg-destructive/5 p-4">
          <p className="flex min-w-0 items-center gap-2 text-sm">
            <TriangleAlert aria-hidden className="size-5 shrink-0 text-destructive" />
            {list.error}
          </p>
          <Button type="button" variant="outline" className="h-11" onClick={() => setAttempt((n) => n + 1)}>
            {t("tryAgain")}
          </Button>
        </div>
      ) : !data ? (
        <RowsSkeleton />
      ) : data.results.length === 0 ? (
        page > 1 && total > 0 ? (
          <RowsSkeleton />
        ) : (
          <div className="flex flex-col items-center gap-3 border border-dashed border-border px-4 py-12 text-center">
            <span aria-hidden className="flex size-12 items-center justify-center border border-border bg-secondary text-secondary-foreground">
              <HgIcon name={filtered ? "search" : "manuscript"} className="size-6" />
            </span>
            <p className="font-medium">{filtered ? t("noMatch") : t(`empty.${tab}`)}</p>
            {filtered ? (
              <Button type="button" variant="outline" className="h-11" onClick={clearFilters}>
                {t("clearFilters")}
              </Button>
            ) : (
              <p className="max-w-prose text-sm text-muted-foreground">{t(`emptyHint.${tab}`)}</p>
            )}
          </div>
        )
      ) : (
        <ul
          aria-label={t(`tabs.${tab}`)}
          aria-busy={list.busy}
          className={cn("divide-y divide-border border border-border transition-opacity", list.busy && "opacity-60")}
        >
          {data.results.map((row) => {
            const view = toView(row);
            return <Row key={view.key} view={view} date={row.created_at} highlighted={returnedTo === view.key} onOpen={openRow} />;
          })}
        </ul>
      )}

      <ListPager
        page={Math.min(page, Math.max(pages, 1))}
        onPage={goToPage}
        total={total}
        pageSize={PROFILE_PAGE_SIZE}
        busy={list.busy}
      />
    </div>
  );
}
