"use client";

import Link from "next/link";
import { useCallback } from "react";
import { useLocale, useTranslations } from "next-intl";

import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { apiFetchJson } from "@/lib/api-client";
import { formatDay } from "@/lib/contribution-stage";
import { dataApiPath } from "@/lib/api-paths";

import { Empty, ListSkeleton, LoadError, PrintArea, authed, tap, useAuthedData } from "./common";

interface Statement {
  holder: string;
  username: string;
  generated_at: string;
  truncated: boolean;
  items: {
    kind: "entity" | "relationship" | "dataset" | "photo";
    id: string;
    ref: string;
    title: string;
    submitted_at: string;
    published_at: string | null;
    path: string;
  }[];
}

const ICONS = { entity: "heritage-site", photo: "upload", dataset: "datasets", relationship: "graph" } as const;

export function StatementView() {
  const t = useTranslations("contributeAids.statement");
  const locale = useLocale();
  const day = (iso: string) => formatDay(locale, iso);
  const load = useCallback(
    (token: string) => apiFetchJson<Statement>(`${dataApiPath("contributor-aids", "statement")}/`, authed(token)),
    [],
  );
  const { data, error, loading, retry } = useAuthedData(load);

  if (loading) return <ListSkeleton />;
  if (error) return <LoadError error={error} onRetry={retry} />;
  if (!data) return null;
  if (data.items.length === 0) return <Empty title={t("none")} description={t("noneHint")} />;

  return (
    <div className="space-y-4">
      <Button type="button" className={`${tap} print:hidden`} onClick={() => window.print()}>{t("print")}</Button>
      <PrintArea>
        <article className="space-y-4 border border-border bg-card p-4 sm:p-6 print:border-0 print:bg-transparent print:p-0">
          <header className="space-y-1 border-b border-border pb-3">
            <h2 className="font-serif text-2xl font-semibold">{t("heading")}</h2>
            <p className="break-words text-sm">{t("holder", { name: data.holder, username: data.username })}</p>
            <p className="text-sm">{t("generated", { date: day(data.generated_at), count: data.items.length })}</p>
          </header>
          <ul className="divide-y divide-border">
            {data.items.map((item) => (
              <li key={`${item.kind}${item.id}`} className="flex break-inside-avoid items-start gap-3 py-3">
                <HgIcon name={ICONS[item.kind]} className="mt-1 size-5 shrink-0 text-primary print:hidden" />
                <div className="min-w-0">
                  <Link href={item.path} className="break-words font-medium underline underline-offset-4">
                    {item.title || t(`kinds.${item.kind}`)}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    {t(`kinds.${item.kind}`)} · {t("ref", { ref: item.ref })} · {t("sent", { date: day(item.submitted_at) })}
                    {item.published_at ? ` · ${t("accepted", { date: day(item.published_at) })}` : ""}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          {data.truncated ? <p className="text-sm">{t("truncated")}</p> : null}
          <footer className="border-t border-border pt-3 text-sm leading-relaxed">{t("certifies")}</footer>
        </article>
      </PrintArea>
    </div>
  );
}
