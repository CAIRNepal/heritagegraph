"use client";

import {
  IconChecks,
  IconCircleCheck,
  IconClock,
  IconHourglass,
  IconListDetails,
  IconUser,
  IconUserOff,
} from "@tabler/icons-react";
import { useLocale, useTranslations } from "next-intl";

import { FilterChip } from "@/components/filter-chip";
import { formatDay } from "@/lib/contribution-stage";

import {
  Async,
  EmptyState,
  InsightsPage,
  PAGE_SIZE,
  Pager,
  Pill,
  Row,
  Rows,
  useInsights,
  useQuery,
} from "./shared";

interface Waiting {
  id: string;
  name: string;
  category: string;
  contributor: { name: string };
  submitted_at: string;
  days_waiting: number;
  eligible_reviewers: number;
  second_review: boolean;
}

interface BottleneckData {
  count: number;
  totals: { waiting: number; ageing: number; no_reviewer: number };
  long_wait_days: number;
  truncated: boolean;
  results: Waiting[];
}

const VIEWS = [
  { key: "", total: "waiting", icon: IconListDetails },
  { key: "ageing", total: "ageing", icon: IconHourglass },
  { key: "no_reviewer", total: "no_reviewer", icon: IconUserOff },
] as const;

export function Bottlenecks() {
  const locale = useLocale();
  const t = useTranslations("adminInsights");
  const { params, page, set } = useQuery();
  const only = params.get("only") ?? "";
  const state = useInsights<BottleneckData>(
    `bottlenecks/?only=${only}&limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`,
  );
  return (
    <InsightsPage section="bottlenecks">
      <Async state={state}>
        {(data) => (
          <>
            <div role="group" aria-label={t("bottlenecks.viewLabel")} className="flex flex-wrap gap-2">
              {VIEWS.map(({ key, total, icon }) => (
                <FilterChip
                  key={total}
                  icon={icon}
                  active={only === key}
                  count={data.totals[total]}
                  onClick={() => set({ only: key || null })}
                >
                  {t(`bottlenecks.views.${total}`, { days: data.long_wait_days })}
                </FilterChip>
              ))}
            </div>
            {data.truncated ? (
              <p className="text-sm text-muted-foreground">{t("bottlenecks.truncated")}</p>
            ) : null}
            {data.results.length === 0 ? (
              <EmptyState
                icon={IconCircleCheck}
                title={t("bottlenecks.emptyTitle")}
                body={t("bottlenecks.empty")}
              />
            ) : (
              <>
                <Rows>
                  {data.results.map((row) => {
                    const stuck = row.eligible_reviewers === 0;
                    const old = row.days_waiting > data.long_wait_days;
                    return (
                      <Row
                        key={row.id}
                        icon={stuck ? IconUserOff : old ? IconHourglass : IconClock}
                        tone={stuck ? "danger" : old ? "action" : "pending"}
                        title={row.name}
                        href={`/review/${row.id}`}
                      >
                        <div className="flex flex-wrap gap-1.5">
                          <Pill tone={old ? "action" : "neutral"} icon={IconClock}>
                            {t("bottlenecks.days", { count: row.days_waiting })}
                          </Pill>
                          <Pill tone={stuck ? "danger" : "neutral"}>
                            {t("bottlenecks.eligible", { count: row.eligible_reviewers })}
                          </Pill>
                          {row.second_review ? (
                            <Pill icon={IconChecks}>{t("bottlenecks.second")}</Pill>
                          ) : null}
                          <Pill>{t.has(`categories.${row.category}`) ? t(`categories.${row.category}`) : row.category}</Pill>
                        </div>
                        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                          <IconUser aria-hidden className="size-4" />
                          {t("bottlenecks.by", {
                            name: row.contributor.name,
                            date: formatDay(locale, row.submitted_at),
                          })}
                        </p>
                      </Row>
                    );
                  })}
                </Rows>
                <Pager total={data.count} busy={state.busy} />
              </>
            )}
          </>
        )}
      </Async>
    </InsightsPage>
  );
}
