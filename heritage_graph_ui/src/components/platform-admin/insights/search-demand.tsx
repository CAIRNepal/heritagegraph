"use client";

import { IconCalendar, IconSearch, IconSearchOff } from "@tabler/icons-react";
import { useLocale, useTranslations } from "next-intl";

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

interface DemandData {
  count: number;
  window_days: number;
  min_searches: number;
  min_days: number;
  results: { query: string; searches: number; days: number; last_searched: string }[];
}

export function SearchDemand() {
  const locale = useLocale();
  const t = useTranslations("adminInsights");
  const { page } = useQuery();
  const state = useInsights<DemandData>(
    `search-demand/?limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`,
  );
  return (
    <InsightsPage section="search">
      <Async state={state}>
        {(data) => {
          const rule = t("search.rule", {
            days: data.window_days,
            min: data.min_searches,
            minDays: data.min_days,
          });
          if (data.results.length === 0) {
            return (
              <EmptyState icon={IconSearchOff} title={t("search.emptyTitle")} body={rule} />
            );
          }
          return (
            <>
              <p className="text-sm text-muted-foreground">{rule}</p>
              <Rows>
                {data.results.map((row) => (
                  <Row key={row.query} icon={IconSearchOff} tone="action" title={row.query}>
                    <div className="flex flex-wrap gap-1.5">
                      <Pill icon={IconSearch} tone="action">
                        {t("search.searches", { count: row.searches })}
                      </Pill>
                      <Pill icon={IconCalendar}>{t("search.days", { count: row.days })}</Pill>
                      <Pill>{t("search.last", { date: formatDay(locale, row.last_searched) })}</Pill>
                    </div>
                  </Row>
                ))}
              </Rows>
              <Pager total={data.count} busy={state.busy} />
            </>
          );
        }}
      </Async>
    </InsightsPage>
  );
}
