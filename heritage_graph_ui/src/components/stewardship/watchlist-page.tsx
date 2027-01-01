"use client";

import { IconCalendarDue, IconCircleCheck, IconUserQuestion, IconUsers } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FilterChip } from "@/components/filter-chip";

import { ChipRow, Notice, PAGE_SIZE, type Page, ReasonDialog, type ReasonRequest, ResourceView, RowButton, Rows, SearchBox, StewardshipPage, Tag, query, useDates, useResource, useStewardshipApi } from "./shared";

interface Person {
  id: number;
  name: string;
  birth_date: string;
  last_check: { checked_on: string; note: string; checked_by: string | null; stale: boolean } | null;
}

const VIEWS = [
  { key: "", label: "all", icon: IconUsers },
  { key: "never", label: "never", icon: IconUserQuestion },
  { key: "stale", label: "stale", icon: IconCalendarDue },
  { key: "current", label: "current", icon: IconCircleCheck },
];

export function WatchlistPage() {
  const t = useTranslations("stewardship");
  const { call } = useStewardshipApi();
  const { day } = useDates();
  const [state, setState] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [request, setRequest] = useState<ReasonRequest | null>(null);
  const resource = useResource<Page<Person> & { state_counts: Record<string, number> }>(
    `watchlist/${query({ state, q: term, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE })}`,
  );
  const rows = resource.data?.results ?? [];

  const record = (person: Person) =>
    setRequest({
      title: t("watchlist.checkTitle", { name: person.name }),
      body: t("watchlist.checkBody"),
      label: t("watchlist.checkNote"),
      confirm: t("watchlist.check"),
      run: async (note) => {
        await call(`watchlist/${person.id}/checks/`, "POST", { note });
        resource.reload();
      },
    });

  return (
    <StewardshipPage page="watchlist">
      <Notice>{t("watchlist.caveat")}</Notice>
      <ChipRow label={t("watchlist.filterLabel")}>
        {VIEWS.map((v) => (
          <FilterChip
            key={v.label}
            icon={v.icon}
            active={state === v.key}
            count={v.key ? resource.data?.state_counts[v.key] : undefined}
            onClick={() => { setState(v.key); setPage(1); }}
          >
            {t(`watchlist.views.${v.label}`)}
          </FilterChip>
        ))}
      </ChipRow>
      <SearchBox placeholder={t("watchlist.search")} onSearch={(value) => { setTerm(value); setPage(1); }} />
      <ResourceView
        resource={resource}
        rows={rows.length}
        emptyTitle={t("watchlist.emptyTitle")}
        emptyBody={t("watchlist.emptyBody")}
        total={resource.data?.count}
        page={page}
        onPage={setPage}
      >
        <Rows label={t("pages.watchlist.title")}>
          {rows.map((person) => (
            <li key={person.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
              <div className="min-w-0 flex-1 basis-64 space-y-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium break-words">{person.name}</span>
                  {!person.last_check ? (
                    <Tag tone="warning">{t("watchlist.views.never")}</Tag>
                  ) : person.last_check.stale ? (
                    <Tag tone="warning">{t("watchlist.views.stale")}</Tag>
                  ) : (
                    <Tag tone="strong">{t("watchlist.views.current")}</Tag>
                  )}
                </p>
                <p className="text-sm text-muted-foreground">
                  {person.birth_date ? t("watchlist.born", { date: person.birth_date }) : t("watchlist.noBirth")} · {t("watchlist.noDeath")}
                </p>
                {person.last_check ? (
                  <p className="text-sm break-words">
                    {t("watchlist.lastCheck", { date: day(person.last_check.checked_on), name: person.last_check.checked_by ?? t("deletedAccount") })}{" "}
                    {person.last_check.note}
                  </p>
                ) : null}
              </div>
              <RowButton onClick={() => record(person)}>{t("watchlist.check")}</RowButton>
            </li>
          ))}
        </Rows>
      </ResourceView>
      <ReasonDialog request={request} onClose={() => setRequest(null)} />
    </StewardshipPage>
  );
}
