"use client";

import {
  IconAlertTriangle,
  IconBan,
  IconCheck,
  IconClock,
  IconDatabase,
  IconExternalLink,
  IconListDetails,
  IconUser,
} from "@tabler/icons-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";

import { FilterChip } from "@/components/filter-chip";
import { formatDay, type StageTone } from "@/lib/contribution-stage";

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

interface Entry {
  id: string;
  title: string;
  institution: string;
  licence: string;
  uploader: { id: string; name: string };
  status: string;
  status_label: string;
  graph_iri: string;
  triple_count: number | null;
  rows_created: number;
  rows_supported: number;
  country: string;
  contains_sensitive: boolean;
  created_at: string;
  events: { to_label: string; actor: { name: string } | null; note: string; created_at: string }[];
}

interface LedgerData {
  count: number;
  by_status: Record<string, number>;
  results: Entry[];
}

function tone(status: string): StageTone {
  if (status === "IMPORTED") return "success";
  if (status === "REJECTED" || status === "IMPORT_FAILED") return "danger";
  if (status === "CHANGES_REQUESTED") return "action";
  return "pending";
}

export function DatasetLedger() {
  const locale = useLocale();
  const t = useTranslations("adminInsights");
  const { params, page, set } = useQuery();
  const status = params.get("status") ?? "";
  const state = useInsights<LedgerData>(
    `datasets/?status=${encodeURIComponent(status)}&limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`,
  );

  return (
    <InsightsPage section="datasets">
      <Async state={state}>
        {(data) => (
          <>
            <div role="group" aria-label={t("datasets.statusLabel")} className="flex flex-wrap gap-2">
              <FilterChip icon={IconListDetails} active={!status} onClick={() => set({ status: null })}>
                {t("all")}
              </FilterChip>
              {Object.entries(data.by_status).map(([key, n]) => (
                <FilterChip
                  key={key}
                  icon={tone(key) === "success" ? IconCheck : tone(key) === "danger" ? IconBan : IconClock}
                  active={status === key}
                  count={n}
                  onClick={() => set({ status: key })}
                >
                  {t.has(`datasets.statuses.${key}`) ? t(`datasets.statuses.${key}`) : key}
                </FilterChip>
              ))}
            </div>
            {data.results.length === 0 ? (
              <EmptyState
                icon={IconDatabase}
                title={t("datasets.emptyTitle")}
                body={t("datasets.empty")}
              />
            ) : (
              <>
                <Rows>
                  {data.results.map((d) => (
                    <Row key={d.id} icon={IconDatabase} tone={tone(d.status)} title={d.title}>
                      <div className="flex flex-wrap gap-1.5">
                        <Pill tone={tone(d.status)}>{d.status_label}</Pill>
                        <Pill icon={IconUser}>
                          <Link href={`/platform-admin/users/${d.uploader.id}`} className="hover:underline">
                            {d.uploader.name}
                          </Link>
                        </Pill>
                        <Pill icon={IconClock}>{formatDay(locale, d.created_at)}</Pill>
                        {d.contains_sensitive ? (
                          <Pill tone="danger" icon={IconAlertTriangle}>
                            {t("datasets.sensitive")}
                          </Pill>
                        ) : null}
                      </div>
                      <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
                        <dt className="text-muted-foreground">{t("datasets.institution")}</dt>
                        <dd>{d.country ? `${d.institution} (${d.country})` : d.institution}</dd>
                        <dt className="text-muted-foreground">{t("datasets.licence")}</dt>
                        <dd>
                          <a
                            href={d.licence}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 break-all underline underline-offset-2 hover:text-primary"
                          >
                            {d.licence}
                            <IconExternalLink aria-hidden className="size-3.5 shrink-0" />
                          </a>
                        </dd>
                        <dt className="text-muted-foreground">{t("datasets.graph")}</dt>
                        <dd className="font-mono text-xs break-all">{d.graph_iri || t("datasets.none")}</dd>
                        <dt className="text-muted-foreground">{t("datasets.size")}</dt>
                        <dd className="tabular-nums">
                          {t("datasets.counts", {
                            triples: d.triple_count ?? 0,
                            rows: d.rows_created,
                            supported: d.rows_supported,
                          })}
                        </dd>
                      </dl>
                      {d.events.length ? (
                        <details className="text-sm">
                          <summary className="cursor-pointer py-1 font-medium">
                            {t("datasets.history", { count: d.events.length })}
                          </summary>
                          <ol className="mt-2 space-y-1.5 border-l border-border pl-3">
                            {d.events.map((e, i) => (
                              <li key={i}>
                                <span className="font-medium">{e.to_label}</span>{" "}
                                <span className="text-muted-foreground">
                                  {e.actor?.name ?? t("datasets.system")} · {formatDay(locale, e.created_at)}
                                </span>
                                {e.note ? <p className="text-muted-foreground">{e.note}</p> : null}
                              </li>
                            ))}
                          </ol>
                        </details>
                      ) : null}
                    </Row>
                  ))}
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
