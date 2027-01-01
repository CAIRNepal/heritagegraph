"use client";

import { IconBuildingCommunity, IconRosetteDiscountCheck, IconStack2 } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FilterChip } from "@/components/filter-chip";

import { ChipRow, PAGE_SIZE, type Page, ReasonDialog, type ReasonRequest, ResourceView, RowButton, Rows, SearchBox, StewardshipPage, Tag, query, useResource, useStewardshipApi } from "./shared";

interface Organisation {
  id: string;
  name: string;
  description: string;
  country: string;
  website: string;
  owner: string | null;
  members: number;
  is_verified: boolean;
}

const VIEWS = [
  { key: "false", label: "unverified", icon: IconBuildingCommunity },
  { key: "true", label: "verified", icon: IconRosetteDiscountCheck },
  { key: "", label: "all", icon: IconStack2 },
];

export function OrganisationsPage() {
  const t = useTranslations("stewardship");
  const { call } = useStewardshipApi();
  const [verified, setVerified] = useState("false");
  const [term, setTerm] = useState("");
  const [page, setPage] = useState(1);
  const [request, setRequest] = useState<ReasonRequest | null>(null);
  const resource = useResource<Page<Organisation>>(
    `organisations/${query({ verified, q: term, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE })}`,
  );
  const rows = resource.data?.results ?? [];

  const ask = (org: Organisation) => {
    const key = org.is_verified ? "remove" : "verify";
    setRequest({
      title: t(`organisations.${key}Title`, { name: org.name }),
      body: t(`organisations.${key}Body`),
      confirm: t(`organisations.${key}`),
      danger: org.is_verified,
      run: async (reason) => {
        await call(`organisations/${org.id}/verification/`, "POST", { verified: !org.is_verified, reason });
        resource.reload();
      },
    });
  };

  return (
    <StewardshipPage page="organisations">
      <ChipRow label={t("organisations.filterLabel")}>
        {VIEWS.map((v) => (
          <FilterChip key={v.label} icon={v.icon} active={verified === v.key} onClick={() => { setVerified(v.key); setPage(1); }}>
            {t(`organisations.views.${v.label}`)}
          </FilterChip>
        ))}
      </ChipRow>
      <SearchBox placeholder={t("organisations.search")} onSearch={(value) => { setTerm(value); setPage(1); }} />
      <ResourceView
        resource={resource}
        rows={rows.length}
        emptyTitle={t("organisations.emptyTitle")}
        emptyBody={t("organisations.emptyBody")}
        total={resource.data?.count}
        page={page}
        onPage={setPage}
      >
        <Rows label={t("pages.organisations.title")}>
          {rows.map((org) => (
            <li key={org.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
              <div className="min-w-0 flex-1 basis-64 space-y-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium break-words">{org.name}</span>
                  {org.is_verified ? (
                    <Tag tone="strong">
                      <IconRosetteDiscountCheck aria-hidden className="size-3" />
                      {t("organisations.views.verified")}
                    </Tag>
                  ) : null}
                </p>
                {org.description ? <p className="line-clamp-2 text-sm break-words">{org.description}</p> : null}
                <p className="text-sm break-all text-muted-foreground">
                  {t("organisations.meta", { count: org.members, owner: org.owner ?? t("organisations.noOwner") })}
                  {org.country ? ` · ${org.country}` : ""}
                  {org.website ? ` · ${org.website}` : ""}
                </p>
              </div>
              <RowButton danger={org.is_verified} onClick={() => ask(org)}>
                {t(org.is_verified ? "organisations.remove" : "organisations.verify")}
              </RowButton>
            </li>
          ))}
        </Rows>
      </ResourceView>
      <ReasonDialog request={request} onClose={() => setRequest(null)} />
    </StewardshipPage>
  );
}
