"use client";

import {
  IconAlertTriangle,
  IconChevronRight,
  IconClockHour4,
  IconCpu,
  IconDatabase,
  IconFlag,
  IconLicense,
  IconLock,
  IconSearch,
  IconTrashX,
  IconUsersGroup,
  IconWorldUpload,
  type Icon,
} from "@tabler/icons-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { ListPager } from "@/components/list-pager";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useUserRoles } from "@/hooks/use-user-roles";
import { getPublicApiUrl } from "@/lib/api-base";
import { apiFetchJson, getApiErrorMessage, isApiError } from "@/lib/api-client";
import { TONE_CLASS, type StageTone } from "@/lib/contribution-stage";
import { cn } from "@/lib/utils";

export const PAGE_SIZE = 20;

export function insightsUrl(path: string): string {
  return `${getPublicApiUrl()}/data/platform-admin/insights/${path}`;
}

/** Filters and page number live in the URL, so refresh, Back and shared links work. */
export function useQuery() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const set = useCallback(
    (next: Record<string, string | null>) => {
      const query = new URLSearchParams(params.toString());
      query.delete("page");
      for (const [key, value] of Object.entries(next)) {
        if (value) query.set(key, value);
        else query.delete(key);
      }
      const qs = query.toString();
      router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );
  return { params, page, set };
}

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  forbidden: boolean;
  busy: boolean;
  reload: () => void;
}

/** GET one insights endpoint. Rows from another filter are never shown under this one. */
export function useInsights<T>(path: string): Loaded<T> {
  const t = useTranslations("adminInsights");
  const { data: session } = useSession();
  const token = session?.accessToken;
  const view = path.replace(/([?&])offset=\d+/, "$1");
  const [result, setResult] = useState<{ view: string; data: T } | null>(null);
  const [failure, setFailure] = useState<{ message: string; forbidden: boolean } | null>(null);
  const [busy, setBusy] = useState(true);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setBusy(true);
    setFailure(null);
    apiFetchJson<T>(insightsUrl(path), {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        setResult({ view, data });
        setBusy(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setFailure({
          message: getApiErrorMessage(err, t("loadError")),
          forbidden: isApiError(err) && err.status === 403,
        });
        setBusy(false);
      });
    return () => controller.abort();
  }, [token, path, view, nonce, t]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return {
    data: result?.view === view ? result.data : null,
    error: failure?.message ?? null,
    forbidden: failure?.forbidden ?? false,
    busy,
    reload,
  };
}

interface Section {
  href: string;
  key: string;
  icon: Icon;
  /** Only platform staff may open it. */
  staffOnly?: boolean;
}

export const SECTIONS: readonly Section[] = [
  { href: "/platform-admin/flags", key: "flags", icon: IconFlag },
  { href: "/platform-admin/source-gaps", key: "gaps", icon: IconLicense },
  { href: "/platform-admin/publication", key: "publication", icon: IconWorldUpload, staffOnly: true },
  { href: "/platform-admin/datasets", key: "datasets", icon: IconDatabase },
  { href: "/platform-admin/sources", key: "sources", icon: IconTrashX },
  { href: "/platform-admin/bottlenecks", key: "bottlenecks", icon: IconClockHour4 },
  { href: "/platform-admin/coverage", key: "coverage", icon: IconUsersGroup },
  { href: "/platform-admin/search-demand", key: "search", icon: IconSearch, staffOnly: true },
  { href: "/platform-admin/ai", key: "ai", icon: IconCpu, staffOnly: true },
];

function InsightsNav() {
  const t = useTranslations("adminInsights");
  const pathname = usePathname();
  const { isStaff } = useUserRoles();
  return (
    <nav aria-label={t("navLabel")}>
      <ul className="grid grid-cols-2 pt-px pl-px sm:grid-cols-3 lg:grid-cols-5">
        {SECTIONS.filter((s) => isStaff || !s.staffOnly).map(({ href, key, icon: LinkIcon }) => {
          const current = pathname === href;
          return (
            <li key={href} className="-mt-px -ml-px border border-border bg-card">
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex h-full min-h-12 items-center gap-2.5 px-3 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                  current
                    ? "bg-secondary font-medium text-secondary-foreground"
                    : "hover:bg-muted hover:text-primary",
                )}
              >
                <LinkIcon aria-hidden className="size-5 shrink-0" />
                {t(`${key}.nav`)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function InsightsPage({
  section,
  children,
}: {
  section: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("adminInsights");
  const Mark = SECTIONS.find((s) => s.key === section)?.icon ?? IconFlag;
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 pb-16">
      <header className="flex items-start gap-4 pt-2">
        <span
          aria-hidden
          className="hidden size-14 shrink-0 items-center justify-center border border-border bg-secondary text-secondary-foreground sm:flex"
        >
          <Mark className="size-7" />
        </span>
        <div className="max-w-2xl">
          <h1 className="font-serif text-4xl leading-tight font-semibold tracking-tight">
            {t(`${section}.title`)}
          </h1>
          <p className="mt-1 text-base text-pretty text-muted-foreground">{t(`${section}.lead`)}</p>
        </div>
      </header>
      <InsightsNav />
      {children}
    </div>
  );
}

export function RowsSkeleton() {
  const t = useTranslations("adminInsights");
  return (
    <div role="status">
      <span className="sr-only">{t("loading")}</span>
      <ul aria-hidden className="divide-y divide-border border border-border bg-card">
        {["w-3/5", "w-2/5", "w-1/2", "w-2/3", "w-1/3"].map((width, i) => (
          <li key={i} className="flex gap-4 p-4">
            <Skeleton className="size-10 shrink-0 motion-reduce:animate-none" />
            <div className="flex-1 space-y-2">
              <Skeleton className={cn("h-4 motion-reduce:animate-none", width)} />
              <Skeleton className="h-3 w-1/4 motion-reduce:animate-none" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function EmptyState({
  icon: Mark,
  title,
  body,
  children,
}: {
  icon: Icon;
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 border border-dashed border-border bg-card px-6 py-14 text-center">
      <span
        aria-hidden
        className="flex size-14 items-center justify-center border border-border bg-secondary text-secondary-foreground"
      >
        <Mark className="size-7" />
      </span>
      <h2 className="font-serif text-2xl font-semibold">{title}</h2>
      <p className="max-w-md text-muted-foreground">{body}</p>
      {children}
    </div>
  );
}

/** Error, forbidden and loading states; ``children`` renders once there is data. */
export function Async<T>({
  state,
  skeleton,
  children,
}: {
  state: Loaded<T>;
  skeleton?: React.ReactNode;
  children: (data: T) => React.ReactNode;
}) {
  const t = useTranslations("adminInsights");
  if (state.forbidden) {
    return <EmptyState icon={IconLock} title={t("forbiddenTitle")} body={t("forbidden")} />;
  }
  return (
    <div aria-busy={state.busy} className="space-y-4">
      {state.error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 border border-destructive/40 bg-destructive/5 p-5"
        >
          <p className="flex items-center gap-2 text-sm">
            <IconAlertTriangle aria-hidden className="size-5 shrink-0 text-destructive" />
            {state.error}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={state.reload}>
            {t("tryAgain")}
          </Button>
        </div>
      ) : null}
      {state.data === null ? (
        state.error ? null : (
          (skeleton ?? <RowsSkeleton />)
        )
      ) : (
        <div className={cn("space-y-4 transition-opacity", state.busy && "opacity-60")}>
          {children(state.data)}
        </div>
      )}
    </div>
  );
}

export function Pager({ total, busy }: { total: number; busy: boolean }) {
  const { page, set } = useQuery();
  return (
    <ListPager
      page={page}
      total={total}
      pageSize={PAGE_SIZE}
      busy={busy}
      onPage={(next) => set({ page: next > 1 ? String(next) : null })}
    />
  );
}

export function Rows({ children }: { children: React.ReactNode }) {
  return <ul className="divide-y divide-border border border-border bg-card">{children}</ul>;
}

export function Pill({
  icon: Mark,
  tone = "neutral",
  children,
}: {
  icon?: Icon;
  tone?: StageTone;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex min-h-6 items-center gap-1.5 border px-2 text-xs font-medium",
        TONE_CLASS[tone],
      )}
    >
      {Mark ? <Mark aria-hidden className="size-3.5" /> : null}
      {children}
    </span>
  );
}

export function Row({
  icon: Mark,
  tone = "neutral",
  title,
  href,
  aside,
  children,
}: {
  icon: Icon;
  tone?: StageTone;
  title: string;
  href?: string | null;
  aside?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
      <div className="flex min-w-0 flex-1 gap-4">
        <span
          aria-hidden
          className={cn("flex size-10 shrink-0 items-center justify-center border", TONE_CLASS[tone])}
        >
          <Mark className="size-5" />
        </span>
        <div className="min-w-0 flex-1 space-y-1.5">
          <h2 className="font-sans text-base leading-snug font-medium break-words">
            {href ? (
              <Link
                href={href}
                className="inline-flex items-center gap-1 hover:text-primary focus-visible:outline-2 focus-visible:outline-ring"
              >
                {title}
                <IconChevronRight aria-hidden className="size-4 shrink-0" />
              </Link>
            ) : (
              title
            )}
          </h2>
          {children}
        </div>
      </div>
      {aside ? <div className="shrink-0 pl-14 sm:pl-0">{aside}</div> : null}
    </li>
  );
}
