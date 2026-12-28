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
import { useTranslations } from "next-intl";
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

const ACCESS = ["all", "reviewer", "curator", "staff", "inactive"] as const;
type Access = (typeof ACCESS)[number];

const ACCESS_ICON: Record<Access, Icon> = {
  all: IconUsers,
  reviewer: IconUserCheck,
  curator: IconScale,
  staff: IconShieldCheck,
  inactive: IconBan,
};

const SORTS = { newest: "-date_joined", oldest: "date_joined", username: "username" } as const;
type Sort = keyof typeof SORTS;

interface UserPage {
  count: number;
  results: PlatformAdminUser[];
}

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
  const t = useTranslations("platformAdmin");
  const name = displayName(user);
  return (
    <li className="group relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 p-4 transition-colors hover:bg-muted/50 md:grid-cols-[auto_minmax(0,1fr)_16rem_7rem_auto]">
      <span
        aria-hidden
        className="flex size-11 items-center justify-center border border-border bg-secondary text-sm font-medium text-secondary-foreground"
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
      <AccessChips user={user} className="col-start-2 row-start-2 md:col-start-3 md:row-start-1" />
      <p className="col-start-2 row-start-3 text-sm text-muted-foreground md:col-start-4 md:row-start-1">
        <span className="md:sr-only">{t("dateJoined")} </span>
        {formatDay(user.date_joined)}
      </p>
      <IconChevronRight
        aria-hidden
        className="col-start-3 row-start-1 size-5 text-muted-foreground transition-colors group-hover:text-primary md:col-start-5"
      />
    </li>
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
  const listRef = useRef<HTMLElement>(null);

  // People from another filter are never shown under the current one.
  const view = `${access}|${search}`;
  const data = result?.view === view ? result.data : null;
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

  const filtered = access !== "all" || Boolean(search);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 pb-16">
      <header className="max-w-2xl pt-2">
        <h1 className="font-serif text-4xl leading-tight font-semibold tracking-tight">{t("usersTitle")}</h1>
        <p className="mt-2 text-base text-pretty text-muted-foreground">{t("usersLead")}</p>
      </header>

      <StaffShortcuts />

      <div role="group" aria-label={t("access.label")} className="flex flex-wrap gap-2">
        {ACCESS.map((a) => (
          <FilterChip
            key={a}
            icon={ACCESS_ICON[a]}
            active={access === a}
            onClick={() => setQuery({ access: a === "all" ? null : a })}
          >
            {t(`access.${a}`)}
          </FilterChip>
        ))}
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
        <Select value={sort} onValueChange={(v) => setQuery({ sort: v === "newest" ? null : v })}>
          <SelectTrigger aria-label={t("sort.label")} className="w-full bg-card data-[size=default]:h-11 sm:w-52">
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

        {data === null ? (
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
            <p
              role="status"
              className="border border-b-0 border-border bg-muted/50 px-4 py-2.5 text-sm text-muted-foreground tabular-nums"
            >
              {t("total", { count: data.count })}
            </p>
            <ul className="divide-y divide-border border border-border bg-card">
              {data.results.map((user) => (
                <UserRow key={user.id} user={user} />
              ))}
            </ul>
            <ListPager
              page={page}
              pages={pages}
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
