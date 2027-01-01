"use client";

import { IconBan, IconKey, IconStack2 } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FilterChip } from "@/components/filter-chip";

import { ChipRow, PAGE_SIZE, type Page, ReasonDialog, type ReasonRequest, ResourceView, RowButton, Rows, SearchBox, StewardshipPage, Tag, query, useDates, useResource, useStewardshipApi } from "./shared";

interface Token {
  id: string;
  name: string;
  owner: { username: string; email: string };
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string;
  revoked_at: string | null;
  usable: boolean;
}

const VIEWS = [
  { key: "live", icon: IconKey },
  { key: "revoked", icon: IconBan },
  { key: "all", icon: IconStack2 },
];

export function TokensPage() {
  const t = useTranslations("stewardship");
  const { call } = useStewardshipApi();
  const { day, time } = useDates();
  const [view, setView] = useState("live");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [request, setRequest] = useState<ReasonRequest | null>(null);
  const resource = useResource<Page<Token>>(
    `tokens/${query({ state: view === "all" ? "" : view, q: term, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE })}`,
  );
  const rows = resource.data?.results ?? [];

  const revoke = (token: Token) =>
    setRequest({
      title: t("tokens.revokeTitle", { name: token.name }),
      body: t("tokens.revokeBody", { owner: token.owner.username }),
      confirm: t("tokens.revoke"),
      danger: true,
      run: async (reason) => {
        await call(`tokens/${token.id}/revoke/`, "POST", { reason });
        resource.reload();
      },
    });

  return (
    <StewardshipPage page="tokens">
      <ChipRow label={t("tokens.filterLabel")}>
        {VIEWS.map((v) => (
          <FilterChip key={v.key} icon={v.icon} active={view === v.key} onClick={() => { setView(v.key); setPage(1); }}>
            {t(`tokens.views.${v.key}`)}
          </FilterChip>
        ))}
      </ChipRow>
      <SearchBox placeholder={t("tokens.search")} onSearch={(value) => { setTerm(value); setPage(1); }} />
      <ResourceView
        resource={resource}
        rows={rows.length}
        emptyTitle={t("tokens.emptyTitle")}
        emptyBody={t("tokens.emptyBody")}
        total={resource.data?.count}
        page={page}
        onPage={setPage}
      >
        <Rows label={t("pages.tokens.title")}>
          {rows.map((token) => (
            <li key={token.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
              <div className="min-w-0 flex-1 basis-64 space-y-1.5">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium break-all">{token.name}</span>
                  {token.revoked_at ? <Tag tone="danger">{t("tokens.revoked")}</Tag> : token.usable ? <Tag tone="strong">{t("tokens.usable")}</Tag> : <Tag>{t("tokens.lapsed")}</Tag>}
                </p>
                <p className="text-sm break-all text-muted-foreground">
                  {token.owner.username} · {token.owner.email}
                </p>
                <p className="flex flex-wrap gap-1.5">
                  {token.scopes.map((scope) => (
                    <Tag key={scope}>{scope}</Tag>
                  ))}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {t("tokens.created", { date: day(token.created_at) })} ·{" "}
                  {token.last_used_at ? t("tokens.used", { date: time(token.last_used_at) }) : t("tokens.neverUsed")} ·{" "}
                  {token.revoked_at ? t("tokens.revokedOn", { date: day(token.revoked_at) }) : t("tokens.expires", { date: day(token.expires_at) })}
                </p>
              </div>
              {token.revoked_at ? null : (
                <RowButton danger onClick={() => revoke(token)}>
                  <IconBan aria-hidden className="size-4" />
                  {t("tokens.revoke")}
                </RowButton>
              )}
            </li>
          ))}
        </Rows>
      </ResourceView>
      <ReasonDialog request={request} onClose={() => setRequest(null)} />
    </StewardshipPage>
  );
}
