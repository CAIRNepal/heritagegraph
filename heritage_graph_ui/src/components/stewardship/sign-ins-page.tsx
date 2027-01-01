"use client";

import { IconAt, IconCalendar, IconNetwork } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FilterChip } from "@/components/filter-chip";

import { ChipRow, Notice, ResourceView, Rows, StewardshipPage, useDates, useResource } from "./shared";

interface Group {
  key: string;
  count: number;
  last: string;
  others: number;
}

interface Failures {
  total: number;
  by_account: Group[];
  by_ip: Group[];
}

export function SignInsPage() {
  const t = useTranslations("stewardship");
  const { time } = useDates();
  const [days, setDays] = useState(7);
  const resource = useResource<Failures>(`sign-ins/?days=${days}`);

  return (
    <StewardshipPage page="signins">
      <ChipRow label={t("signins.periodLabel")}>
        {[1, 7, 30].map((value) => (
          <FilterChip key={value} icon={IconCalendar} active={days === value} onClick={() => setDays(value)}>
            {t("signins.days", { count: value })}
          </FilterChip>
        ))}
      </ChipRow>
      <ResourceView resource={resource} rows={resource.data?.total ?? 0} emptyTitle={t("signins.emptyTitle")} emptyBody={t("signins.emptyBody")}>
        <p role="status" className="text-sm text-muted-foreground">
          {t("signins.total", { count: resource.data?.total ?? 0 })}
        </p>
        <div className="grid gap-4 lg:grid-cols-2">
          {(
            [
              ["account", IconAt, resource.data?.by_account],
              ["ip", IconNetwork, resource.data?.by_ip],
            ] as const
          ).map(([kind, GroupIcon, groups]) => (
            <section key={kind} className="min-w-0 space-y-2">
              <h2 className="flex items-center gap-2 font-serif text-2xl font-semibold">
                <GroupIcon aria-hidden className="size-5" />
                {t(`signins.${kind}Title`)}
              </h2>
              <Rows label={t(`signins.${kind}Title`)}>
                {groups?.map((group) => (
                  <li key={group.key || "unknown"} className="flex items-start justify-between gap-4 p-4">
                    <div className="min-w-0">
                      <p className="font-medium break-all">{group.key || t("signins.unknown")}</p>
                      <p className="text-xs text-muted-foreground">
                        {t(`signins.${kind}Others`, { count: group.others })} · {t("signins.last", { date: time(group.last) })}
                      </p>
                    </div>
                    <span className="font-serif text-3xl font-semibold tabular-nums">{group.count}</span>
                  </li>
                ))}
              </Rows>
            </section>
          ))}
        </div>
      </ResourceView>
      <Notice>{t("signins.limits")}</Notice>
    </StewardshipPage>
  );
}
