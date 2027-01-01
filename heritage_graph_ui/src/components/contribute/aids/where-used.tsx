"use client";

import Link from "next/link";
import { useCallback } from "react";
import { useTranslations } from "next-intl";

import { HgIcon } from "@/components/hg-icon";
import { apiFetchJson } from "@/lib/api-client";
import { dataApiPath } from "@/lib/api-paths";

import { Empty, ListSkeleton, LoadError, authed, useAuthedData } from "./common";
import { ShareToCommunity } from "./share-to-community";

interface Used {
  records: { ref: string; name: string; path: string; sources: string[]; links_to_yours: boolean }[];
  stories: { slug: string; title: string; path: string }[];
}

export function WhereUsed() {
  const t = useTranslations("contributeAids.used");
  const load = useCallback((token: string) => apiFetchJson<Used>(`${dataApiPath("contributor-aids", "where-used")}/`, authed(token)), []);
  const { data, error, loading, retry } = useAuthedData(load);

  if (loading) return <ListSkeleton />;
  if (error) return <LoadError error={error} onRetry={retry} />;
  if (!data) return null;
  if (data.records.length === 0 && data.stories.length === 0) {
    return <Empty title={t("none")} description={t("noneHint")} />;
  }

  return (
    <div className="space-y-6">
      {data.records.length > 0 ? (
        <section className="space-y-2" aria-labelledby="used-records">
          <h2 id="used-records" className="font-serif text-xl font-semibold">{t("records")}</h2>
          <ul className="divide-y divide-border border border-border bg-card">
            {data.records.map((r) => (
              <li key={r.ref} className="flex items-start gap-3 p-4">
                <HgIcon name="provenance" className="mt-1 size-5 shrink-0 text-primary" />
                <div className="min-w-0 space-y-1">
                  <Link href={r.path} className="break-words font-medium underline underline-offset-4">{r.name}</Link>
                  {r.sources.length > 0 ? (
                    <p className="break-words text-sm text-muted-foreground">{t("cites", { sources: r.sources.join("; ") })}</p>
                  ) : null}
                  {r.links_to_yours ? <p className="text-sm text-muted-foreground">{t("links")}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {data.stories.length > 0 ? (
        <section className="space-y-2" aria-labelledby="used-stories">
          <h2 id="used-stories" className="font-serif text-xl font-semibold">{t("stories")}</h2>
          <ul className="divide-y divide-border border border-border bg-card">
            {data.stories.map((s) => (
              <li key={s.slug} className="space-y-2 p-4">
                <div className="flex items-start gap-3">
                  <HgIcon name="oral-history" className="mt-1 size-5 shrink-0 text-primary" />
                  <Link href={s.path} className="break-words font-medium underline underline-offset-4">{s.title}</Link>
                </div>
                <ShareToCommunity title={s.title} path={s.path} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
