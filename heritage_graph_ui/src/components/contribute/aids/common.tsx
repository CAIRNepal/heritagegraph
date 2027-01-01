"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";

import { HgIcon, type HgIconName } from "@/components/hg-icon";
import { StatePanel } from "@/components/state-panel";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetchJson } from "@/lib/api-client";
import { dataApiPath } from "@/lib/api-paths";
import { cn } from "@/lib/utils";

import type { RecordAccess } from "./logic";

/** 44px targets for anything tapped on a phone. */
export const tap = "min-h-11";

export function useToken(): string | undefined {
  const { data } = useSession();
  return (data as { accessToken?: string } | null)?.accessToken;
}

export function authed(token: string): RequestInit {
  return { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } };
}

export async function fetchRecordAccess(token: string, refs: string[]): Promise<Record<string, RecordAccess>> {
  if (refs.length === 0) return {};
  const body = await apiFetchJson<{ results: Record<string, RecordAccess> }>(
    `${dataApiPath("contributor-aids", "record-access")}/?refs=${encodeURIComponent(refs.slice(0, 50).join(","))}`,
    authed(token),
  );
  return body.results;
}

/** Loads once the session token is there, and again on `retry`. */
export function useAuthedData<T>(load: ((token: string) => Promise<T>) | null) {
  const token = useToken();
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: load !== null,
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!load) {
      setState({ data: null, error: null, loading: false });
      return;
    }
    if (!token) return;
    let live = true;
    setState({ data: null, error: null, loading: true });
    load(token).then(
      (data) => live && setState({ data, error: null, loading: false }),
      (e: unknown) =>
        live && setState({ data: null, error: e instanceof Error ? e.message : String(e), loading: false }),
    );
    return () => {
      live = false;
    };
  }, [load, token, attempt]);

  return { ...state, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}

export function AidPage({
  icon,
  title,
  intro,
  children,
  backToKit = true,
}: {
  icon: HgIconName;
  title: string;
  intro: string;
  children: ReactNode;
  backToKit?: boolean;
}) {
  const t = useTranslations("contributeAids.common");
  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6 sm:py-8">
      <header className="space-y-3 print:hidden">
        {backToKit ? (
          <Link
            href="/contribute/field-kit"
            className={cn(tap, "inline-flex items-center text-sm text-muted-foreground underline underline-offset-4")}
          >
            {t("back")}
          </Link>
        ) : null}
        <div className="flex items-start gap-3 border-b border-border pb-4">
          <span className="flex size-11 shrink-0 items-center justify-center border border-border bg-primary/10 text-primary">
            <HgIcon name={icon} className="size-6" />
          </span>
          <div>
            <h1 className="font-serif text-2xl font-semibold">{title}</h1>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{intro}</p>
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  const t = useTranslations("contributeAids.common");
  return (
    <div role="status" aria-label={t("loading")} className="space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-none" />
      ))}
    </div>
  );
}

export function LoadError({ error, onRetry }: { error: string; onRetry: () => void }) {
  const t = useTranslations("contributeAids.common");
  return <StatePanel variant="error" title={t("loadFailed")} description={error} onRetry={onRetry} />;
}

export function Empty({ title, description }: { title: string; description?: string }) {
  return <StatePanel variant="empty" title={title} description={description} />;
}

/** Prints `#aid-print` alone, in black, without the app around it. */
export function PrintArea({ children }: { children: ReactNode }) {
  return (
    <div id="aid-print">
      <style>{`@media print { body * { visibility: hidden; } #aid-print, #aid-print * { visibility: visible; } #aid-print { position: absolute; inset: 0 auto auto 0; width: 100%; color-scheme: light; } #aid-print, #aid-print * { color: CanvasText !important; } }`}</style>
      {children}
    </div>
  );
}
