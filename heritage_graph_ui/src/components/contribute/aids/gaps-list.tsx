"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";

import { HgIcon, type HgIconName } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { apiFetchJson } from "@/lib/api-client";
import { getPublicApiUrl } from "@/lib/api-base";
import { cn } from "@/lib/utils";

import { Empty, ListSkeleton, LoadError, authed, fetchRecordAccess, tap, useAuthedData } from "./common";
import { AID_KINDS, gapField, recordAction, type AidKind, type GapWhat } from "./logic";
import { ReportProblem } from "./report-problem";

const WHAT: Record<GapWhat, HgIconName> = { date: "calendar", place: "place", description: "manuscript" };

interface GapResponse {
  missing_counts: Record<string, number>;
  results: { ref: string; name: string }[];
}

export function GapsList() {
  const t = useTranslations("contributeAids.gaps");
  const tk = useTranslations("contributeAids.kinds");
  const [what, setWhat] = useState<GapWhat>("date");
  const [kind, setKind] = useState<AidKind>("structure");
  const field = gapField(what, kind);

  const load = useCallback(
    async (token: string) => {
      const base = getPublicApiUrl().replace(/\/$/, "");
      const gaps = await apiFetchJson<GapResponse>(
        `${base}/api/v1/graph/gaps/?kind=${kind}&field=${field}&limit=30`,
        authed(token),
      );
      const access = await fetchRecordAccess(token, gaps.results.map((r) => r.ref));
      return { total: gaps.missing_counts[field as string] ?? 0, rows: gaps.results, access };
    },
    [kind, field],
  );
  const { data, error, loading, retry } = useAuthedData(field ? load : null);

  const chip = (active: boolean) => cn(tap, "inline-flex items-center gap-2 border px-4 text-sm",
    active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("whatLabel")}>
        {(Object.keys(WHAT) as GapWhat[]).map((w) => (
          <button key={w} type="button" aria-pressed={what === w} className={chip(what === w)} onClick={() => setWhat(w)}>
            <HgIcon name={WHAT[w]} className="size-4" />
            {t(`what.${w}`)}
          </button>
        ))}
      </div>
      <label className="block space-y-1 text-sm font-medium">
        {t("kindLabel")}
        <select className={cn(tap, "block w-full border border-input bg-background px-2 text-base sm:text-sm")}
          value={kind} onChange={(e) => setKind(e.target.value as AidKind)}>
          {AID_KINDS.map((k) => (
            <option key={k} value={k}>{tk(k)}</option>
          ))}
        </select>
      </label>

      {!field ? <Empty title={t("notRecorded")} /> : null}
      {loading ? <ListSkeleton /> : null}
      {error ? <LoadError error={error} onRetry={retry} /> : null}
      {data && data.rows.length === 0 ? <Empty title={t("none")} description={t("noneHint")} /> : null}
      {data && data.rows.length > 0 ? (
        <>
          <p className="text-sm text-muted-foreground" role="status">
            {t("count", { total: data.total, shown: data.rows.length })}
          </p>
          <ul className="divide-y divide-border border border-border bg-card">
            {data.rows.map((row) => {
              const access = data.access[row.ref];
              if (!access) return null;
              const action = recordAction(access, what);
              return (
                <li key={row.ref} className="space-y-2 p-4">
                  <div className="flex items-start gap-3">
                    <HgIcon name={WHAT[what]} className="mt-1 size-5 shrink-0 text-primary" />
                    <div className="min-w-0">
                      <p className="break-words font-medium">{row.name}</p>
                      <p className="text-sm text-muted-foreground">{t(`hint.${action.mode}`)}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-start gap-2">
                    <Button asChild className={tap} variant={action.mode === "view" ? "outline" : "default"}>
                      <Link href={action.href}>{t(`action.${action.mode}`)}</Link>
                    </Button>
                    {access.entity_id ? <ReportProblem name={row.name} entityId={access.entity_id} /> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </div>
  );
}
