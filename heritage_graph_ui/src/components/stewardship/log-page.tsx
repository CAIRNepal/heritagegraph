"use client";

import { IconBuildingCommunity, IconEyeOff, IconHeartHandshake, IconKey, IconListDetails, IconLogin2, IconShieldLock, IconUserOff, IconUserQuestion, type Icon } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FilterChip } from "@/components/filter-chip";
import { useUserRoles } from "@/hooks/use-user-roles";

import { ChipRow, PAGE_SIZE, type Page, ResourceView, Rows, SearchBox, StewardshipPage, query, useDates, useResource } from "./shared";

interface Entry {
  id: string;
  action: string;
  category: string;
  actor: string | null;
  anonymous: boolean;
  target_type: string;
  target: string | null;
  reason: string;
  created_at: string;
}

const CATEGORY_ICON: Record<string, Icon> = {
  account: IconUserOff,
  token: IconKey,
  auth: IconLogin2,
  privacy: IconShieldLock,
  record: IconEyeOff,
  organisation: IconBuildingCommunity,
  consent: IconUserQuestion,
  community: IconHeartHandshake,
};
const STAFF_ONLY = ["account", "token", "privacy"];
const FILTERS = ["account", "token", "privacy", "record", "organisation", "consent", "community"];

export function ActionLogPage() {
  const t = useTranslations("stewardship");
  const { isStaff } = useUserRoles();
  const { time } = useDates();
  const [category, setCategory] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const resource = useResource<Page<Entry>>(
    `log/${query({ category, q: term, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE })}`,
  );
  const pick = (next: string) => {
    setCategory(next);
    setPage(1);
  };
  const rows = resource.data?.results ?? [];

  return (
    <StewardshipPage page="log">
      <ChipRow label={t("log.filterLabel")}>
        <FilterChip icon={IconListDetails} active={!category} onClick={() => pick("")}>
          {t("all")}
        </FilterChip>
        {FILTERS.filter((c) => isStaff || !STAFF_ONLY.includes(c)).map((c) => (
          <FilterChip key={c} icon={CATEGORY_ICON[c]} active={category === c} onClick={() => pick(c)}>
            {t(`log.categories.${c}`)}
          </FilterChip>
        ))}
      </ChipRow>
      <SearchBox placeholder={t("log.search")} onSearch={(value) => { setTerm(value); setPage(1); }} />
      <ResourceView
        resource={resource}
        rows={rows.length}
        emptyTitle={t("log.emptyTitle")}
        emptyBody={t("log.emptyBody")}
        total={resource.data?.count}
        page={page}
        onPage={setPage}
      >
        <Rows label={t("pages.log.title")}>
          {rows.map((entry) => {
            const EntryIcon = CATEGORY_ICON[entry.category] ?? IconListDetails;
            return (
              <li key={entry.id} className="flex gap-3 p-4">
                <span aria-hidden className="flex size-10 shrink-0 items-center justify-center border border-border bg-secondary text-secondary-foreground">
                  <EntryIcon className="size-5" />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="break-words">
                    <span className="font-medium">
                      {entry.actor ?? (entry.anonymous ? t("someone") : t("deletedAccount"))}
                    </span>{" "}
                    {t.has(`log.actions.${entry.action}`) ? t(`log.actions.${entry.action}`) : entry.action}{" "}
                    <span className="font-medium">{entry.target ?? t("deletedAccount")}</span>
                  </p>
                  {entry.reason ? <p className="text-sm break-words text-muted-foreground">{entry.reason}</p> : null}
                  <p className="text-xs text-muted-foreground tabular-nums">{time(entry.created_at)}</p>
                </div>
              </li>
            );
          })}
        </Rows>
      </ResourceView>
    </StewardshipPage>
  );
}
