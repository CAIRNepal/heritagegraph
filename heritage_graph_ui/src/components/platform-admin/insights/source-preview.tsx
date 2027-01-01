"use client";

import {
  IconArrowLeft,
  IconBan,
  IconBook2,
  IconInfoCircle,
  IconQuote,
  IconSearch,
  IconFileText,
} from "@tabler/icons-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

interface Source {
  id: string;
  name: string;
  author: string;
  publication_year: string;
  source_type: string;
  removed_at: string | null;
  removal_reason: string;
  cited_by: number;
}

interface ListData {
  count: number;
  results: Source[];
}

interface CitationData {
  source: Source;
  count: number;
  records: { id: string; name: string; kind: string; url: string | null; published: boolean }[];
  claim_count: number;
  claims: { id: string; property: string; value: string; primary: boolean }[];
  proposal_count: number;
}

function SourceList() {
  const t = useTranslations("adminInsights");
  const { params, page, set } = useQuery();
  const search = params.get("search") ?? "";
  const [draft, setDraft] = useState(search);
  useEffect(() => setDraft(search), [search]);
  const state = useInsights<ListData>(
    `sources/?search=${encodeURIComponent(search)}&limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`,
  );

  return (
    <>
      <form
        role="search"
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          set({ search: draft.trim() || null });
        }}
      >
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t("sources.search")}
          aria-label={t("sources.search")}
          className="h-11 bg-card"
        />
        <Button type="submit" variant="outline" className="h-11">
          <IconSearch aria-hidden className="size-4" />
          {t("sources.searchButton")}
        </Button>
      </form>
      <Async state={state}>
        {(data) =>
          data.results.length === 0 ? (
            <EmptyState icon={IconBook2} title={t("sources.emptyTitle")} body={t("sources.empty")} />
          ) : (
            <>
              <Rows>
                {data.results.map((s) => (
                  <Row
                    key={s.id}
                    icon={s.removed_at ? IconBan : IconBook2}
                    tone={s.removed_at ? "danger" : "pending"}
                    title={s.name}
                    aside={
                      <Button
                        type="button"
                        variant="outline"
                        className="h-11"
                        onClick={() => set({ source: s.id })}
                        aria-label={t("sources.previewNamed", { name: s.name })}
                      >
                        {t("sources.preview")}
                      </Button>
                    }
                  >
                    <div className="flex flex-wrap gap-1.5">
                      <Pill>{s.source_type}</Pill>
                      <Pill tone={s.cited_by ? "action" : "neutral"} icon={IconQuote}>
                        {t("sources.citedBy", { count: s.cited_by })}
                      </Pill>
                      {s.removed_at ? <Pill tone="danger">{t("sources.removed")}</Pill> : null}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {[s.author, s.publication_year].filter(Boolean).join(", ")}
                    </p>
                  </Row>
                ))}
              </Rows>
              <Pager total={data.count} busy={state.busy} />
            </>
          )
        }
      </Async>
    </>
  );
}

function Citations({ id }: { id: string }) {
  const locale = useLocale();
  const t = useTranslations("adminInsights");
  const { page, set } = useQuery();
  const state = useInsights<CitationData>(
    `sources/${encodeURIComponent(id)}/citations/?limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`,
  );
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="h-11"
        onClick={() => set({ source: null })}
      >
        <IconArrowLeft aria-hidden className="size-4" />
        {t("sources.back")}
      </Button>
      <Async state={state}>
        {({ source, ...data }) => (
          <>
            <section className="space-y-3 border border-border bg-card p-5">
              <h2 className="font-serif text-2xl font-semibold break-words">{source.name}</h2>
              <div className="flex flex-wrap gap-1.5">
                <Pill>{source.source_type}</Pill>
                <Pill icon={IconFileText} tone="action">
                  {t("sources.records", { count: data.count })}
                </Pill>
                <Pill icon={IconQuote} tone="action">
                  {t("sources.claims", { count: data.claim_count })}
                </Pill>
                {data.proposal_count ? (
                  <Pill>{t("sources.proposals", { count: data.proposal_count })}</Pill>
                ) : null}
              </div>
              {source.removed_at ? (
                <p className="text-sm text-destructive">
                  {t("sources.removedOn", {
                    date: formatDay(locale, source.removed_at),
                    reason: source.removal_reason,
                  })}
                </p>
              ) : null}
              <p className="flex items-start gap-2 text-sm text-muted-foreground">
                <IconInfoCircle aria-hidden className="mt-0.5 size-4 shrink-0" />
                {t("sources.howToRemove")}
              </p>
            </section>
            {data.records.length ? (
              <>
                <Rows>
                  {data.records.map((r) => (
                    <Row
                      key={`${r.kind}-${r.id}`}
                      icon={IconFileText}
                      tone={r.published ? "success" : "neutral"}
                      title={r.name}
                      href={r.url}
                    >
                      <div className="flex flex-wrap gap-1.5">
                        <Pill>{r.kind}</Pill>
                        <Pill tone={r.published ? "success" : "neutral"}>
                          {r.published ? t("sources.published") : t("sources.unpublished")}
                        </Pill>
                      </div>
                    </Row>
                  ))}
                </Rows>
                <Pager total={data.count} busy={state.busy} />
              </>
            ) : (
              <EmptyState
                icon={IconFileText}
                title={t("sources.noRecordsTitle")}
                body={t("sources.noRecords")}
              />
            )}
            {data.claims.length ? (
              <section className="space-y-2">
                <h2 className="font-serif text-xl font-semibold">{t("sources.claimsTitle")}</h2>
                <Rows>
                  {data.claims.map((c) => (
                    <Row key={c.id} icon={IconQuote} title={c.property}>
                      <p className="text-sm break-words">{c.value}</p>
                      <Pill>{c.primary ? t("sources.primary") : t("sources.supporting")}</Pill>
                    </Row>
                  ))}
                </Rows>
              </section>
            ) : null}
          </>
        )}
      </Async>
    </>
  );
}

export function SourcePreview() {
  const { params } = useQuery();
  const id = params.get("source");
  return (
    <InsightsPage section="sources">{id ? <Citations id={id} /> : <SourceList />}</InsightsPage>
  );
}
