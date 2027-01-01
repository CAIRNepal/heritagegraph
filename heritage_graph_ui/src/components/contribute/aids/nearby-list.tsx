"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";

import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { apiFetchJson } from "@/lib/api-client";
import { dataApiPath } from "@/lib/api-paths";
import { cn } from "@/lib/utils";

import { Empty, ListSkeleton, LoadError, authed, tap, useAuthedData } from "./common";
import { byDistance, coarsePosition, type Point } from "./logic";
import { ReportProblem } from "./report-problem";
import { ShareToCommunity } from "./share-to-community";

interface Place extends Point {
  ref: string;
  kind: string;
  pk: number;
  name: string;
}

/** The exact position lives in this component's state and nowhere else. */
export function NearbyList() {
  const t = useTranslations("contributeAids.nearby");
  const tk = useTranslations("contributeAids.kinds");
  const [here, setHere] = useState<Point | null>(null);
  const [phase, setPhase] = useState<"idle" | "locating" | "denied" | "failed">("idle");

  const ask = () => {
    if (!navigator.geolocation) return setPhase("failed");
    setPhase("locating");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setHere({ lat: p.coords.latitude, lng: p.coords.longitude });
        setPhase("idle");
      },
      (e) => setPhase(e.code === e.PERMISSION_DENIED ? "denied" : "failed"),
      { timeout: 20000, maximumAge: 60000 },
    );
  };

  const load = useCallback(
    async (token: string) => {
      const c = coarsePosition(here as Point);
      const body = await apiFetchJson<{ results: Place[] }>(`${dataApiPath("contributor-aids", "places")}/?lat=${c.lat}&lng=${c.lng}`, authed(token));
      return byDistance(here as Point, body.results);
    },
    [here],
  );
  const { data, error, loading, retry } = useAuthedData(here ? load : null);

  return (
    <div className="space-y-4">
      <div className="space-y-3 border border-border bg-card p-4">
        <p className="text-sm leading-relaxed text-muted-foreground">{t("privacy")}</p>
        <Button type="button" className={cn(tap, "gap-2")} disabled={phase === "locating"} onClick={ask}>
          <HgIcon name="map" className="size-4" />
          {phase === "locating" ? t("locating") : here ? t("again") : t("use")}
        </Button>
      </div>
      {phase === "denied" || phase === "failed" ? (
        <p className="border border-warning/40 bg-warning/5 p-3 text-sm" role="alert">{t(phase)}</p>
      ) : null}
      {here && loading ? <ListSkeleton /> : null}
      {error ? <LoadError error={error} onRetry={retry} /> : null}
      {data && data.length === 0 ? <Empty title={t("none")} description={t("noneHint")} /> : null}
      {data && data.length > 0 ? (
        <ul className="divide-y divide-border border border-border bg-card">
          {data.map((p) => (
            <li key={p.ref} className="space-y-2 p-4">
              <div className="flex items-start gap-3">
                <HgIcon name="place" className="mt-1 size-5 shrink-0 text-primary" />
                <div className="min-w-0 flex-1">
                  <Link href={`/knowledge/${p.kind}/view/${p.pk}`} className="break-words font-medium underline underline-offset-4">
                    {p.name}
                  </Link>
                  <p className="text-sm text-muted-foreground">{tk(p.kind)}</p>
                </div>
                <span className="shrink-0 font-mono text-sm">
                  {p.km < 1 ? t("metres", { n: Math.round(p.km * 100) * 10 }) : t("km", { n: p.km.toFixed(1) })}
                </span>
              </div>
              <div className="flex flex-wrap items-start gap-2">
                <Button asChild variant="outline" className={tap}>
                  <Link href={`/contribute/then-and-now?record=${p.ref}`}>{t("thenNow")}</Link>
                </Button>
                <ReportProblem name={p.name} recordRef={p.ref} />
                <ShareToCommunity title={p.name} path={`/knowledge/${p.kind}/view/${p.pk}`} />
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
