"use client";

import {
  IconChecklist,
  IconDatabase,
  IconFileCertificate,
  IconFlag,
  IconHistory,
} from "@tabler/icons-react";
import { useLocale, useTranslations } from "next-intl";

import { Skeleton } from "@/components/ui/skeleton";
import { formatDay } from "@/lib/contribution-stage";

import { Async, Pill, useInsights } from "./shared";

interface HistoryData {
  terms: { current_version: string; accepted_version: string; accepted_at: string | null };
  contributions: Record<string, number>;
  decisions_received: Record<string, number>;
  flags: { on_their_work: number; open_on_their_work: number; raised_by_them: number };
  datasets: Record<string, number> | null;
}

function Group({
  icon: Mark,
  title,
  children,
}: {
  icon: typeof IconFlag;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-3 p-4">
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center border border-border bg-secondary text-secondary-foreground"
      >
        <Mark className="size-5" />
      </span>
      <div className="min-w-0 space-y-1.5">
        <h3 className="font-sans text-sm font-medium">{title}</h3>
        <div className="flex flex-wrap gap-1.5">{children}</div>
      </div>
    </div>
  );
}

function Counts({ values, ns }: { values: Record<string, number>; ns: string }) {
  const t = useTranslations("adminInsights");
  const entries = Object.entries(values);
  if (!entries.length) {
    return <span className="text-sm text-muted-foreground">{t("history.none")}</span>;
  }
  return entries.map(([key, n]) => (
    <Pill key={key}>
      {t.has(`${ns}.${key}`) ? t(`${ns}.${key}`) : key}
      <span className="tabular-nums">{n}</span>
    </Pill>
  ));
}

/** What this person has contributed and agreed to. For the user page in platform admin. */
export function ContributorHistory({ userId }: { userId: string }) {
  const locale = useLocale();
  const t = useTranslations("adminInsights");
  const state = useInsights<HistoryData>(`contributors/${encodeURIComponent(userId)}/`);
  return (
    <section aria-labelledby="contributor-history" className="border border-border bg-card">
      <h2
        id="contributor-history"
        className="flex items-center gap-2 border-b border-border p-4 font-serif text-xl font-semibold"
      >
        <IconHistory aria-hidden className="size-5" />
        {t("history.title")}
      </h2>
      <Async state={state} skeleton={<Skeleton className="m-4 h-32 motion-reduce:animate-none" />}>
        {({ terms, flags, ...data }) => (
          <div className="divide-y divide-border">
            <Group icon={IconFileCertificate} title={t("history.terms")}>
              {terms.accepted_version ? (
                <Pill tone={terms.accepted_version === terms.current_version ? "success" : "action"}>
                  {t("history.accepted", {
                    version: terms.accepted_version,
                    date: terms.accepted_at ? formatDay(locale, terms.accepted_at) : "",
                  })}
                </Pill>
              ) : (
                <Pill tone="action">{t("history.notAccepted")}</Pill>
              )}
              {terms.accepted_version && terms.accepted_version !== terms.current_version ? (
                <Pill>{t("history.current", { version: terms.current_version })}</Pill>
              ) : null}
            </Group>
            <Group icon={IconChecklist} title={t("history.contributions")}>
              <Counts values={data.contributions} ns="history.statuses" />
            </Group>
            <Group icon={IconChecklist} title={t("history.decisions")}>
              <Counts values={data.decisions_received} ns="history.verdicts" />
            </Group>
            <Group icon={IconFlag} title={t("history.flags")}>
              <Pill tone={flags.open_on_their_work ? "action" : "neutral"}>
                {t("history.openFlags", { count: flags.open_on_their_work })}
              </Pill>
              <Pill>{t("history.allFlags", { count: flags.on_their_work })}</Pill>
              <Pill>{t("history.raised", { count: flags.raised_by_them })}</Pill>
            </Group>
            {data.datasets ? (
              <Group icon={IconDatabase} title={t("history.datasets")}>
                <Counts values={data.datasets} ns="datasets.statuses" />
              </Group>
            ) : null}
          </div>
        )}
      </Async>
    </section>
  );
}
