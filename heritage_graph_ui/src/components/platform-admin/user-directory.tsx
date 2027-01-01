"use client";

import {
  IconAlertTriangle,
  IconBan,
  IconChevronRight,
  IconScale,
  IconSearch,
  IconShieldCheck,
  IconUserCheck,
  IconUsers,
  IconX,
  type Icon,
} from "@tabler/icons-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { FilterChip } from "@/components/filter-chip";
import { HgIcon } from "@/components/hg-icon";
import { ListPager } from "@/components/list-pager";
import { AccessChips } from "@/components/platform-admin/access-chips";
import { StaffShortcuts } from "@/components/platform-admin/staff-shortcuts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { getPublicApiUrl } from "@/lib/api-base";
import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { formatDay } from "@/lib/contribution-stage";
import { displayName, initials, type PlatformAdminUser } from "@/lib/platform-admin";
import { archivalSecondaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

const ACCESS = ["all", "reviewer", "curator", "staff", "inactive", "leftover"] as const;
type Access = (typeof ACCESS)[number];

const ACCESS_ICON: Record<Access, Icon> = {
  all: IconUsers,
  reviewer: IconUserCheck,
  curator: IconScale,
  staff: IconShieldCheck,
  inactive: IconBan,
  leftover: IconAlertTriangle,
};

const SORTS = { newest: "-date_joined", oldest: "date_joined", username: "username" } as const;
type Sort = keyof typeof SORTS;

interface UserPage {
  count: number;
  results: PlatformAdminUser[];
}

/**
 * Person, access, joined, chevron. Columns follow the list's own width, since the
 * sidebar can leave a tablet less room than a phone; below that the cells stack.
 */
const ROW_GRID = "@2xl:grid @2xl:grid-cols-[minmax(0,1fr)_minmax(0,18rem)_8rem_1.25rem]";

export function UserListSkeleton() {
  const t = useTranslations("platformAdmin");
  return (
    <div role="status">
      <span className="sr-only">{t("loadingUsers")}</span>
      <ul aria-hidden="true" className="divide-y divide-border border border-border bg-card">
        {["w-32", "w-44", "w-28", "w-40", "w-36", "w-32"].map((width, i) => (
          <li key={i} className="flex items-center gap-4 p-4">
            <Skeleton className="size-11 shrink-0 motion-reduce:animate-none" />
            <div className="flex-1 space-y-2">
              <Skeleton className={cn("h-4 max-w-full motion-reduce:animate-none", width)} />
              <Skeleton className="h-3 w-24 motion-reduce:animate-none" />
            </div>
            <Skeleton className="hidden h-6 w-32 motion-reduce:animate-none sm:block" />
          </li>
        ))}
      </ul>
    </div>
  );
}

function UserRow({ user }: { user: PlatformAdminUser }) {
  const locale = useLocale();
  const t = useTranslations("platformAdmin");
  const name = displayName(user);
  return (
    <div
      role="row"
      className={cn(
        "group relative flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 transition-colors hover:bg-muted/50",
        ROW_GRID,
      )}
    >
      <div role="cell" className="flex min-w-0 flex-1 basis-4/5 items-center gap-3">
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center border border-border bg-secondary text-sm font-medium text-secondary-foreground"
        >
          {initials(name)}
        </span>
        <div className="min-w-0">
          <h2 className="truncate font-sans text-base leading-snug font-medium">
            <Link
              href={`/platform-admin/users/${user.id}`}
              className="after:absolute after:inset-0 group-hover:text-primary focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
            >
              {name}
            </Link>
          </h2>
          <p className="truncate text-sm text-muted-foreground">@{user.username}</p>
        </div>
      </div>
      <div role="cell" className="order-1 min-w-0 pl-13 @2xl:order-none @2xl:pl-0">
        <AccessChips user={user} />
      </div>
      <p
        role="cell"
        className="order-1 ml-auto text-xs whitespace-nowrap text-muted-foreground tabular-nums @2xl:order-none @2xl:ml-0 @2xl:text-sm"
      >
        <span className="@2xl:hidden">{t("dateJoined")} </span>
        {formatDay(locale, user.date_joined)}
      </p>
      <IconChevronRight
        aria-hidden
        className="size-5 shrink-0 justify-self-end text-muted-foreground transition-colors group-hover:text-primary"
      />
    </div>
  );
}

export function UserDirectory() {
  const t = useTranslations("platformAdmin");
  const { data: session } = useSession();
  const token = session?.accessToken;

  // The URL is the only copy of the filters, so refresh, Back and shared links work.
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const access = ACCESS.find((a) => a === params.get("access")) ?? "all";
  const sort = (Object.keys(SORTS) as Sort[]).find((s) => s === params.get("sort")) ?? "newest";
  const search = (params.get("search") ?? "").trim();
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);

  const [draft, setDraft] = useState(search);
  const [result, setResult] = useState<{ view: string; data: UserPage } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [reload, setReload] = useState(0);
  const [summary, setSummary] = useState<{ search: string; counts: Record<Access, number> } | null>(null);
  const listRef = useRef<HTMLElement>(null);

  // People from another filter are never shown under the current one.
  const view = `${access}|${search}`;
  const data = result?.view === view ? result.data : null;
  const pages = Math.max(1, Math.ceil((data?.count ?? 0) / PAGE_SIZE));

  // Counts for another search would be wrong here, so they are dropped.
  const counts = summary?.search === search ? summary.counts : null;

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
    if (!token) return;
    const controller = new AbortController();
    const query = new URLSearchParams({
      limit: String(PAGE_SIZE),
      offset: String((page - 1) * PAGE_SIZE),
      ordering: SORTS[sort],
    });
    if (access !== "all") query.set("access", access);
    if (search) query.set("search", search);

    setBusy(true);
    setError(null);
    apiFetchJson<UserPage>(`${getPublicApiUrl()}/data/api/platform-admin/users/?${query}`, {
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
        setError(getApiErrorMessage(err, t("loadError")));
        setBusy(false);
      });
    return () => controller.abort();
  }, [token, access, sort, search, page, view, reload, t]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    const query = search ? `?${new URLSearchParams({ search })}` : "";
    apiFetchJson<Record<Access, number>>(`${getPublicApiUrl()}/data/api/platform-admin/users/summary/${query}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: controller.signal,
    })
      .then((next) => {
        if (!controller.signal.aborted) setSummary({ search, counts: next });
      })
      .catch(() => {
        // The filters work without counts; a stale number would mislead.
        if (!controller.signal.aborted) setSummary(null);
      });
    return () => controller.abort();
  }, [token, search, reload]);

  // An old link can point past the end of a shorter list: step back to its last page.
  const pastEnd = !busy && data !== null && data.count > 0 && page > pages;
  useEffect(() => {
    if (!pastEnd) return;
    const query = new URLSearchParams(params.toString());
    if (pages > 1) query.set("page", String(pages));
    else query.delete("page");
    const qs = query.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [pastEnd, pages, params, pathname, router]);

  const filtered = access !== "all" || Boolean(search);
  const leftover = access === "all" && !search ? (counts?.leftover ?? 0) : 0;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 pb-16 sm:space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 pt-2">
        <div className="min-w-0 max-w-2xl">
          <h1 className="font-serif text-4xl leading-tight font-semibold tracking-tight">{t("usersTitle")}</h1>
          <p className="mt-1 text-base text-pretty text-muted-foreground max-sm:sr-only">{t("usersLead")}</p>
        </div>
        <StaffShortcuts variant="menu" />
      </header>

      {leftover > 0 ? (
        <section
          aria-label={t("leftover.label")}
          className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border border-warning bg-warning-soft px-4 py-3 text-warning-on-soft"
        >
          <p className="flex min-w-0 flex-1 basis-72 items-start gap-2.5 text-sm">
            <IconAlertTriangle aria-hidden className="mt-0.5 size-5 shrink-0" />
            {t("leftover.message", { count: leftover })}
          </p>
          <Button
            type="button"
            variant="outline"
            className={cn(archivalSecondaryButton, "h-11 border-current px-4 text-warning-on-soft hover:text-warning-on-soft")}
            onClick={() => setQuery({ access: "leftover" })}
          >
            {t("leftover.show", { count: leftover })}
          </Button>
        </section>
      ) : null}

      <div className="space-y-3">
        {/* One scrolling line on a phone, so the filters do not push people down the page. */}
        <div
          role="group"
          aria-label={t("access.label")}
          className="-mx-1 flex gap-2 overflow-x-auto p-1 whitespace-nowrap sm:flex-wrap sm:overflow-visible [&>button]:shrink-0"
        >
          {ACCESS.filter((a) => a !== "leftover" || access === a).map((a) => (
            <FilterChip
              key={a}
              icon={ACCESS_ICON[a]}
              active={access === a}
              count={counts?.[a]}
              onClick={() => setQuery({ access: a === "all" ? null : a })}
            >
              {t(`access.${a}`)}
            </FilterChip>
          ))}
        </div>

        <form
          role="search"
          className="flex gap-2"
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
              className="h-11 bg-card pr-11 pl-9 text-ellipsis"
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
          <Button
            type="submit"
            variant="outline"
            aria-label={t("search")}
            className={cn(archivalSecondaryButton, "h-11 w-11 bg-card px-0 sm:w-auto sm:px-5")}
          >
            <IconSearch aria-hidden className="size-4 sm:hidden" />
            <span className="max-sm:hidden">{t("search")}</span>
          </Button>
        </form>
      </div>

      <section ref={listRef} aria-label={t("usersTitle")} aria-busy={busy} className="scroll-mt-24 space-y-4">
        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 border border-destructive/40 bg-destructive/5 p-5"
          >
            <p className="flex items-center gap-2 text-sm">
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
            <UserListSkeleton />
          )
        ) : data.results.length === 0 ? (
          <div className="flex flex-col items-center gap-3 border border-dashed border-border bg-card px-6 py-14 text-center">
            <span className="flex size-14 items-center justify-center border border-border bg-secondary text-secondary-foreground">
              <HgIcon name="person" className="size-7" />
            </span>
            <h2 className="font-serif text-2xl font-semibold">{t("noUsersTitle")}</h2>
            <p className="max-w-md text-muted-foreground">{t("noUsers")}</p>
            {filtered || page > 1 ? (
              <Button
                type="button"
                variant="outline"
                className={cn(archivalSecondaryButton, "h-11 px-5")}
                onClick={() => setQuery({ access: null, search: null })}
              >
                {t("showAll")}
              </Button>
            ) : null}
          </div>
        ) : (
          <div className={cn("transition-opacity", busy && "opacity-60")}>
            <div className="@container border border-border bg-card">
              <div className="flex items-center justify-between gap-4 border-b border-border bg-muted/50 pl-4">
                <p role="status" className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">
                  {t("total", { count: data.count })}
                </p>
                <Select value={sort} onValueChange={(v) => setQuery({ sort: v === "newest" ? null : v })}>
                  <SelectTrigger
                    aria-label={t("sort.label")}
                    className="w-auto gap-2 border-0 border-l border-border bg-transparent px-4 dark:bg-transparent data-[size=default]:h-11"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="end">
                    {(Object.keys(SORTS) as Sort[]).map((s) => (
                      <SelectItem key={s} value={s}>
                        {t(`sort.${s}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div role="table" aria-label={t("usersTitle")} className="divide-y divide-border">
                <div
                  role="row"
                  className={cn("label-caps gap-x-4 px-4 py-2.5 text-muted-foreground @max-2xl:sr-only", ROW_GRID)}
                >
                  <span role="columnheader">{t("columns.person")}</span>
                  <span role="columnheader">{t("columns.access")}</span>
                  <span role="columnheader">{t("dateJoined")}</span>
                </div>
                {data.results.map((user) => (
                  <UserRow key={user.id} user={user} />
                ))}
              </div>
            </div>
            <ListPager
              page={page}
              total={data.count}
              pageSize={PAGE_SIZE}
              busy={busy}
              onPage={(next) => {
                setQuery({ page: next > 1 ? String(next) : null }, "push");
                listRef.current?.scrollIntoView({ block: "start" });
              }}
            />
          </div>
        )}
      </section>
    </div>
  );
}
