"use client";

import {
  IconAlertTriangle,
  IconBuildingCommunity,
  IconEyeOff,
  IconHeartHandshake,
  IconHistory,
  IconKey,
  IconLockAccess,
  IconLogin2,
  IconSearch,
  IconShieldLock,
  IconUserOff,
  IconUsersGroup,
  IconUserQuestion,
  type Icon,
} from "@tabler/icons-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { ListPager } from "@/components/list-pager";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useUserRoles } from "@/hooks/use-user-roles";
import { getPublicApiUrl } from "@/lib/api-base";
import { ApiError, apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { archivalSecondaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

export const PAGE_SIZE = 20;

export interface Page<T> {
  count: number;
  results: T[];
}

/** Calls the stewardship API as the signed-in person, or anonymously. */
export function useStewardshipApi() {
  const { data: session, status } = useSession();
  const token = session?.accessToken;
  const call = useCallback(
    <T,>(path: string, method = "GET", body?: unknown, signal?: AbortSignal) =>
      apiFetchJson<T>(`${getPublicApiUrl()}/api/v1/stewardship/${path}`, {
        method,
        signal,
        headers: {
          Accept: "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      }),
    [token],
  );
  return { call, token, ready: status !== "loading" };
}

/** Loads `path` again whenever it changes or `reload` is called. */
export function useResource<T>(path: string) {
  const { call, token } = useStewardshipApi();
  const [state, setState] = useState<{ path: string; data?: T; error?: string; forbidden?: boolean }>({ path: "" });
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    setBusy(true);
    call<T>(path, "GET", undefined, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ path, data });
        setBusy(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          path,
          error: getApiErrorMessage(err),
          forbidden: err instanceof ApiError && err.status === 403,
        });
        setBusy(false);
      });
    return () => controller.abort();
  }, [call, token, path, tick]);

  // Rows of another filter are never shown under the current one.
  const current = state.path === path;
  return {
    data: current ? state.data : undefined,
    error: current ? state.error : undefined,
    forbidden: current ? state.forbidden : false,
    busy,
    reload: useCallback(() => setTick((n) => n + 1), []),
  };
}

export function query(params: Record<string, string | number | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export function useDates() {
  const locale = useLocale();
  const format = (iso: string | null | undefined, options: Intl.DateTimeFormatOptions) => {
    if (!iso) return "";
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(locale, options);
  };
  return {
    day: (iso: string | null | undefined) => format(iso, { year: "numeric", month: "short", day: "numeric" }),
    time: (iso: string | null | undefined) =>
      format(iso, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }),
  };
}

export const PAGES: { href: string; key: string; icon: Icon; staffOnly: boolean }[] = [
  { href: "/platform-admin/takedowns", key: "takedowns", icon: IconEyeOff, staffOnly: false },
  { href: "/platform-admin/sensitivity", key: "sensitivity", icon: IconShieldLock, staffOnly: false },
  { href: "/platform-admin/living-people", key: "watchlist", icon: IconUserQuestion, staffOnly: false },
  { href: "/platform-admin/community-authority", key: "community", icon: IconHeartHandshake, staffOnly: false },
  { href: "/platform-admin/accounts", key: "accounts", icon: IconUserOff, staffOnly: true },
  { href: "/platform-admin/anonymisation", key: "anonymisation", icon: IconUsersGroup, staffOnly: true },
  { href: "/platform-admin/tokens", key: "tokens", icon: IconKey, staffOnly: true },
  { href: "/platform-admin/sign-ins", key: "signins", icon: IconLogin2, staffOnly: true },
  { href: "/platform-admin/organisations", key: "organisations", icon: IconBuildingCommunity, staffOnly: true },
  { href: "/platform-admin/action-log", key: "log", icon: IconHistory, staffOnly: false },
];

/** Links between the safety and access pages. */
export function StewardshipNav({ className }: { className?: string }) {
  const t = useTranslations("stewardship");
  const pathname = usePathname();
  const { isStaff } = useUserRoles();
  return (
    <nav aria-label={t("navLabel")} className={className}>
      <ul className="-mx-1 flex gap-2 overflow-x-auto p-1 sm:flex-wrap sm:overflow-visible">
        {PAGES.filter((p) => isStaff || !p.staffOnly).map(({ href, key, icon: PageIcon }) => {
          const current = pathname === href;
          return (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex h-11 items-center gap-2 border px-3 text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  current
                    ? "border-foreground bg-secondary font-medium text-secondary-foreground"
                    : "border-border bg-card text-foreground hover:border-foreground",
                )}
              >
                <PageIcon aria-hidden className="size-4" />
                {t(`pages.${key}.nav`)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function StewardshipPage({ page, children }: { page: string; children: React.ReactNode }) {
  const t = useTranslations("stewardship");
  const PageIcon = PAGES.find((p) => p.key === page)?.icon ?? IconLockAccess;
  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 pb-16 sm:space-y-5">
      <header className="flex items-start gap-4 pt-2">
        <span
          aria-hidden
          className="flex size-14 shrink-0 items-center justify-center border border-border bg-secondary text-secondary-foreground max-sm:hidden"
        >
          <PageIcon className="size-7" />
        </span>
        <div className="min-w-0 max-w-2xl">
          <h1 className="font-serif text-4xl leading-tight font-semibold tracking-tight">{t(`pages.${page}.title`)}</h1>
          <p className="mt-1 text-pretty text-muted-foreground">{t(`pages.${page}.lead`)}</p>
        </div>
      </header>
      <StewardshipNav />
      {children}
    </div>
  );
}

export function SearchBox({ placeholder, onSearch }: { placeholder: string; onSearch: (term: string) => void }) {
  const t = useTranslations("stewardship");
  const [draft, setDraft] = useState("");
  return (
    <form
      role="search"
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(draft.trim());
      }}
    >
      <div className="relative min-w-0 flex-1">
        <IconSearch aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (!e.target.value) onSearch("");
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          className="h-11 bg-card pl-9"
        />
      </div>
      <Button type="submit" variant="outline" className={cn(archivalSecondaryButton, "h-11 bg-card px-5")}>
        {t("search")}
      </Button>
    </form>
  );
}

export function ChipRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="-mx-1 flex gap-2 overflow-x-auto p-1 whitespace-nowrap sm:flex-wrap sm:overflow-visible [&>button]:shrink-0"
    >
      {children}
    </div>
  );
}

export function Tag({ tone = "plain", children }: { tone?: "plain" | "warning" | "danger" | "strong"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 border px-2 py-0.5 text-xs",
        tone === "plain" && "border-border text-muted-foreground",
        tone === "strong" && "border-foreground text-foreground",
        tone === "warning" && "border-warning bg-warning-soft text-warning-on-soft",
        tone === "danger" && "border-destructive/50 bg-destructive/5 text-destructive",
      )}
    >
      {children}
    </span>
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2.5 border border-warning bg-warning-soft px-4 py-3 text-sm text-warning-on-soft">
      <IconAlertTriangle aria-hidden className="mt-0.5 size-5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

function Panel({ icon: PanelIcon, title, body, action }: { icon: Icon; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 border border-dashed border-border bg-card px-6 py-14 text-center">
      <span aria-hidden className="flex size-14 items-center justify-center border border-border bg-secondary text-secondary-foreground">
        <PanelIcon className="size-7" />
      </span>
      <h2 className="font-serif text-2xl font-semibold">{title}</h2>
      {body ? <p className="max-w-md text-muted-foreground">{body}</p> : null}
      {action}
    </div>
  );
}

interface ResourceViewProps {
  resource: { data?: unknown; error?: string; forbidden?: boolean; busy: boolean; reload: () => void };
  /** Rows on this page; zero shows the empty state. */
  rows: number;
  emptyTitle: string;
  emptyBody: string;
  total?: number;
  page?: number;
  onPage?: (page: number) => void;
  children: React.ReactNode;
}

/** Loading, forbidden, error and empty states around one list. */
export function ResourceView({ resource, rows, emptyTitle, emptyBody, total, page, onPage, children }: ResourceViewProps) {
  const t = useTranslations("stewardship");
  if (resource.forbidden) {
    return <Panel icon={IconLockAccess} title={t("forbiddenTitle")} body={t("forbiddenBody")} />;
  }
  if (resource.error) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border border-destructive/40 bg-destructive/5 p-5">
        <p className="flex items-center gap-2 text-sm">
          <IconAlertTriangle aria-hidden className="size-5 shrink-0 text-destructive" />
          {resource.error}
        </p>
        <Button type="button" size="sm" variant="outline" onClick={resource.reload}>
          {t("tryAgain")}
        </Button>
      </div>
    );
  }
  if (resource.data === undefined) {
    return (
      <div role="status">
        <span className="sr-only">{t("loading")}</span>
        <div aria-hidden className="divide-y divide-border border border-border bg-card">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-2 p-4">
              <Skeleton className="h-4 w-2/5 motion-reduce:animate-none" />
              <Skeleton className="h-3 w-3/4 motion-reduce:animate-none" />
            </div>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div aria-busy={resource.busy} className={cn("space-y-4", resource.busy && "opacity-60")}>
      {rows === 0 ? <Panel icon={IconSearch} title={emptyTitle} body={emptyBody} /> : children}
      {page && onPage ? (
        <ListPager page={page} total={total ?? 0} pageSize={PAGE_SIZE} busy={resource.busy} onPage={onPage} />
      ) : null}
    </div>
  );
}

export function Rows({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <ul aria-label={label} className="divide-y divide-border border border-border bg-card">
      {children}
    </ul>
  );
}

export function RowButton({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={onClick}
      className={cn(
        archivalSecondaryButton,
        "h-11 gap-2 px-4",
        danger && "border-destructive/50 text-destructive hover:border-destructive hover:text-destructive",
      )}
    >
      {children}
    </Button>
  );
}

export interface ReasonRequest {
  title: string;
  body: React.ReactNode;
  confirm: string;
  danger?: boolean;
  /** Replaces the "Reason" label, e.g. for a note or a typed username. */
  label?: string;
  optional?: boolean;
  singleLine?: boolean;
  run: (text: string) => Promise<unknown>;
}

/** A confirmation that collects the reason kept in the action log. */
export function ReasonDialog({ request, onClose }: { request: ReasonRequest | null; onClose: () => void }) {
  const t = useTranslations("stewardship");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setText("");
    setError(null);
  }, [request]);

  if (!request) return null;
  const Field = request.singleLine ? Input : Textarea;
  return (
    <ConfirmActionDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={request.title}
      confirmLabel={request.confirm}
      cancelLabel={t("cancel")}
      confirmVariant={request.danger ? "destructive" : "default"}
      description={
        <div className="space-y-3">
          <div>{request.body}</div>
          <label className="block space-y-1.5">
            <span className="font-medium text-foreground">{request.label ?? t("reason")}</span>
            <Field
              value={text}
              autoComplete="off"
              maxLength={2000}
              onChange={(e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setText(e.target.value)}
            />
          </label>
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      }
      onConfirm={async () => {
        if (!request.optional && !text.trim()) {
          setError(t("reasonRequired"));
          return;
        }
        try {
          await request.run(text.trim());
          onClose();
        } catch (err) {
          setError(getApiErrorMessage(err));
        }
      }}
    />
  );
}
