"use client";

import {
  IconCircleCheck,
  IconMoon,
  IconShieldExclamation,
  IconTags,
  IconUserCheck,
} from "@tabler/icons-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";

import { formatDay } from "@/lib/contribution-stage";

import { Async, InsightsPage, Pill, Row, Rows, useInsights } from "./shared";

interface Person {
  id: string;
  name: string;
}

interface CoverageData {
  active_reviewers: number;
  inactive_after_days: number;
  inactive: { person: Person; last_decision: string | null; since: string }[];
  no_areas: Person[];
  areas: { category: string; pending: number; reviewers: Person[] }[];
}

function PersonLink({ person }: { person: Person }) {
  return (
    <Link href={`/platform-admin/users/${person.id}`} className="underline underline-offset-2 hover:text-primary">
      {person.name}
    </Link>
  );
}

export function Coverage() {
  const locale = useLocale();
  const t = useTranslations("adminInsights");
  const state = useInsights<CoverageData>("coverage/");
  return (
    <InsightsPage section="coverage">
      <Async state={state}>
        {(data) => (
          <>
            <section className="space-y-2">
              <h2 className="font-serif text-2xl font-semibold">{t("coverage.areasTitle")}</h2>
              <p className="text-sm text-muted-foreground">
                {t("coverage.areasLead", { count: data.active_reviewers })}
              </p>
              <Rows>
                {data.areas.map((area) => {
                  const gap = area.reviewers.length === 0;
                  return (
                    <Row
                      key={area.category}
                      icon={gap ? IconShieldExclamation : IconTags}
                      tone={gap ? (area.pending ? "danger" : "action") : "success"}
                      title={t(`categories.${area.category}`)}
                      aside={
                        <Pill tone={area.pending ? "pending" : "neutral"}>
                          {t("coverage.pending", { count: area.pending })}
                        </Pill>
                      }
                    >
                      {gap ? (
                        <p className="text-sm">{t("coverage.nobody")}</p>
                      ) : (
                        <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                          {area.reviewers.map((p) => (
                            <PersonLink key={p.id} person={p} />
                          ))}
                        </p>
                      )}
                    </Row>
                  );
                })}
              </Rows>
            </section>
            <section className="space-y-2">
              <h2 className="font-serif text-2xl font-semibold">{t("coverage.quietTitle")}</h2>
              <p className="text-sm text-muted-foreground">
                {t("coverage.quietLead", { days: data.inactive_after_days })}
              </p>
              {data.inactive.length ? (
                <Rows>
                  {data.inactive.map((row) => (
                    <Row
                      key={row.person.id}
                      icon={IconMoon}
                      tone="action"
                      title={row.person.name}
                      href={`/platform-admin/users/${row.person.id}`}
                    >
                      <p className="text-sm text-muted-foreground">
                        {row.last_decision
                          ? t("coverage.lastDecision", { date: formatDay(locale, row.last_decision) })
                          : t("coverage.never", { date: formatDay(locale, row.since) })}
                      </p>
                    </Row>
                  ))}
                </Rows>
              ) : (
                <p className="flex items-center gap-2 border border-border bg-card p-4 text-sm">
                  <IconCircleCheck aria-hidden className="size-5 text-success" />
                  {t("coverage.allActive")}
                </p>
              )}
            </section>
            {data.no_areas.length ? (
              <section className="space-y-2 border border-border bg-card p-4">
                <h2 className="flex items-center gap-2 font-serif text-xl font-semibold">
                  <IconUserCheck aria-hidden className="size-5" />
                  {t("coverage.noAreasTitle")}
                </h2>
                <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
                  {data.no_areas.map((p) => (
                    <PersonLink key={p.id} person={p} />
                  ))}
                </p>
              </section>
            ) : null}
          </>
        )}
      </Async>
    </InsightsPage>
  );
}
