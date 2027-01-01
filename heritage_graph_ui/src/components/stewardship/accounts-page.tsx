"use client";

import { IconUserCheck, IconUserOff, IconUsers } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FilterChip } from "@/components/filter-chip";

import { ChipRow, Notice, PAGE_SIZE, type Page, ReasonDialog, type ReasonRequest, ResourceView, RowButton, Rows, SearchBox, StewardshipPage, Tag, query, useDates, useResource, useStewardshipApi } from "./shared";

interface Account {
  id: string;
  username: string;
  email: string;
  is_active: boolean;
  is_staff: boolean;
  is_superuser: boolean;
  is_self: boolean;
  live_tokens: number;
  suspension: { reason: string; at: string } | null;
}

const STATES = [
  { value: "", key: "all", icon: IconUsers },
  { value: "active", key: "active", icon: IconUserCheck },
  { value: "suspended", key: "suspended", icon: IconUserOff },
];

export function AccountsPage() {
  const t = useTranslations("stewardship");
  const { call } = useStewardshipApi();
  const { day } = useDates();
  const [state, setState] = useState("");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [request, setRequest] = useState<ReasonRequest | null>(null);
  const resource = useResource<Page<Account>>(
    `accounts/${query({ state, q: term, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE })}`,
  );
  const rows = resource.data?.results ?? [];

  const ask = (account: Account) => {
    const verb = account.is_active ? "suspend" : "reinstate";
    setRequest({
      title: t(`accounts.${verb}Title`, { name: account.username }),
      body: t(`accounts.${verb}Body`, { count: account.live_tokens }),
      confirm: t(`accounts.${verb}`),
      danger: account.is_active,
      run: async (reason) => {
        await call(`accounts/${account.id}/${verb}/`, "POST", { reason });
        resource.reload();
      },
    });
  };

  return (
    <StewardshipPage page="accounts">
      <ChipRow label={t("accounts.filterLabel")}>
        {STATES.map((s) => (
          <FilterChip key={s.key} icon={s.icon} active={state === s.value} onClick={() => { setState(s.value); setPage(1); }}>
            {t(`accounts.states.${s.key}`)}
          </FilterChip>
        ))}
      </ChipRow>
      <SearchBox placeholder={t("accounts.search")} onSearch={(value) => { setTerm(value); setPage(1); }} />
      <ResourceView
        resource={resource}
        rows={rows.length}
        emptyTitle={t("accounts.emptyTitle")}
        emptyBody={t("accounts.emptyBody")}
        total={resource.data?.count}
        page={page}
        onPage={setPage}
      >
        <Rows label={t("pages.accounts.title")}>
          {rows.map((account) => (
            <li key={account.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
              <div className="min-w-0 flex-1 basis-56 space-y-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium break-all">{account.username}</span>
                  {account.is_superuser ? <Tag tone="strong">{t("accounts.superuser")}</Tag> : account.is_staff ? <Tag tone="strong">{t("accounts.staff")}</Tag> : null}
                  {account.is_active ? null : <Tag tone="danger">{t("accounts.states.suspended")}</Tag>}
                </p>
                <p className="text-sm break-all text-muted-foreground">{account.email}</p>
                {account.suspension ? (
                  <p className="text-sm break-words">
                    {t("accounts.since", { date: day(account.suspension.at) })} {account.suspension.reason}
                  </p>
                ) : null}
              </div>
              {account.is_self ? (
                <span className="text-sm text-muted-foreground">{t("accounts.you")}</span>
              ) : (
                <RowButton danger={account.is_active} onClick={() => ask(account)}>
                  {account.is_active ? <IconUserOff aria-hidden className="size-4" /> : <IconUserCheck aria-hidden className="size-4" />}
                  {t(account.is_active ? "accounts.suspend" : "accounts.reinstate")}
                </RowButton>
              )}
            </li>
          ))}
        </Rows>
      </ResourceView>
      <Notice>{t("accounts.warning")}</Notice>
      <ReasonDialog request={request} onClose={() => setRequest(null)} />
    </StewardshipPage>
  );
}
