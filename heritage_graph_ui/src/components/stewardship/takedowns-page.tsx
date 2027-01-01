"use client";

import { IconCircleCheck, IconCircleX, IconEye, IconEyeOff, IconInbox, IconLoader, IconMail } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FilterChip } from "@/components/filter-chip";

import { ReportRecordButton } from "./report-record";
import { ChipRow, Notice, PAGE_SIZE, type Page, ReasonDialog, type ReasonRequest, ResourceView, RowButton, Rows, StewardshipPage, Tag, query, useDates, useResource, useStewardshipApi } from "./shared";

interface Report {
  id: string;
  record: { access_tier: string } | null;
  record_label: string;
  type_label: string;
  concern: string;
  explanation: string;
  contact: string;
  reporter: string | null;
  status: string;
  triage_note: string;
  triaged_by: string | null;
  created_at: string;
  hide_id: string | null;
}

interface Hidden {
  id: string;
  record_label: string;
  type_label: string;
  reason: string;
  hidden_by: string | null;
  created_at: string;
}

const VIEWS = [
  { key: "open", icon: IconInbox },
  { key: "reviewing", icon: IconLoader },
  { key: "actioned", icon: IconCircleCheck },
  { key: "dismissed", icon: IconCircleX },
  { key: "hidden", icon: IconEyeOff },
];

export function TakedownsPage() {
  const t = useTranslations("stewardship");
  const { call } = useStewardshipApi();
  const { day } = useDates();
  const [view, setView] = useState("open");
  const [page, setPage] = useState(1);
  const [request, setRequest] = useState<ReasonRequest | null>(null);
  const window_ = { limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE };
  const hiddenView = view === "hidden";
  const reports = useResource<Page<Report> & { status_counts: Record<string, number> }>(
    `reports/${query({ status: hiddenView ? "open" : view, ...window_ })}`,
  );
  const hides = useResource<Page<Hidden>>(`hides/${query(hiddenView ? window_ : { limit: 1 })}`);
  const active = hiddenView ? hides : reports;
  const rows = reports.data?.results ?? [];
  const reload = () => {
    reports.reload();
    hides.reload();
  };

  const act = (key: string, name: string, path: string, body: (text: string) => object, extra: Partial<ReasonRequest> = {}) =>
    setRequest({
      title: t(`takedowns.${key}Title`, { name }),
      body: t(`takedowns.${key}Body`),
      confirm: t(`takedowns.${key}`),
      ...extra,
      run: async (text) => {
        await call(path, "POST", body(text));
        reload();
      },
    });
  const triage = (report: Report, status: string, key: string, optional = false) =>
    act(key, report.record_label, `reports/${report.id}/triage/`, (note) => ({ status, note }), {
      optional,
      label: t("note"),
    });
  const restore = (id: string, name: string) => act("restore", name, `hides/${id}/restore/`, (reason) => ({ reason }));

  return (
    <StewardshipPage page="takedowns">
      <ChipRow label={t("takedowns.filterLabel")}>
        {VIEWS.map((v) => (
          <FilterChip
            key={v.key}
            icon={v.icon}
            active={view === v.key}
            count={v.key === "hidden" ? hides.data?.count : reports.data ? (reports.data.status_counts[v.key] ?? 0) : undefined}
            onClick={() => { setView(v.key); setPage(1); }}
          >
            {t(`takedowns.views.${v.key}`)}
          </FilterChip>
        ))}
      </ChipRow>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-muted-foreground">{t("takedowns.elsewhere")}</p>
        <ReportRecordButton label={t("takedowns.add")} onSent={reload} />
      </div>
      <ResourceView
        resource={active}
        rows={hiddenView ? (hides.data?.results.length ?? 0) : rows.length}
        emptyTitle={t(`takedowns.empty.${hiddenView ? "hiddenTitle" : "title"}`)}
        emptyBody={t(`takedowns.empty.${hiddenView ? "hiddenBody" : "body"}`)}
        total={active.data?.count}
        page={page}
        onPage={setPage}
      >
        {hiddenView ? (
          <Rows label={t("takedowns.views.hidden")}>
            {hides.data?.results.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
                <div className="min-w-0 flex-1 basis-64 space-y-1">
                  <p className="font-medium break-words">{row.record_label}</p>
                  <p className="text-sm break-words">{row.reason}</p>
                  <p className="text-xs text-muted-foreground">
                    {t("takedowns.hiddenBy", { type: row.type_label, name: row.hidden_by ?? t("deletedAccount"), date: day(row.created_at) })}
                  </p>
                </div>
                <RowButton onClick={() => restore(row.id, row.record_label)}>
                  <IconEye aria-hidden className="size-4" />
                  {t("takedowns.restore")}
                </RowButton>
              </li>
            ))}
          </Rows>
        ) : (
          <Rows label={t("pages.takedowns.title")}>
            {rows.map((report) => (
              <li key={report.id} className="space-y-3 p-4">
                <div className="space-y-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-serif text-xl font-semibold break-words">{report.record_label}</span>
                    <Tag>{report.type_label}</Tag>
                    <Tag tone="warning">{t(`report.concerns.${report.concern}`)}</Tag>
                    {report.hide_id ? <Tag tone="danger"><IconEyeOff aria-hidden className="size-3" />{t("takedowns.isHidden")}</Tag> : null}
                  </p>
                  <p className="break-words whitespace-pre-line">{report.explanation}</p>
                  <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
                    <span>{t("takedowns.from", { name: report.reporter ?? t("someone"), date: day(report.created_at) })}</span>
                    {report.contact ? (
                      <span className="inline-flex items-center gap-1.5 break-all">
                        <IconMail aria-hidden className="size-4" />
                        {report.contact}
                      </span>
                    ) : (
                      <span>{t("takedowns.noContact")}</span>
                    )}
                  </p>
                  {report.triage_note ? (
                    <p className="border-l-2 border-border pl-3 text-sm break-words">
                      {report.triaged_by ? `${report.triaged_by}: ` : ""}
                      {report.triage_note}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {report.status === "open" ? (
                    <RowButton onClick={() => triage(report, "reviewing", "start", true)}>{t("takedowns.start")}</RowButton>
                  ) : null}
                  {report.hide_id ? (
                    <RowButton onClick={() => restore(report.hide_id as string, report.record_label)}>
                      <IconEye aria-hidden className="size-4" />
                      {t("takedowns.restore")}
                    </RowButton>
                  ) : report.record?.access_tier === "public" ? (
                    <RowButton
                      danger
                      onClick={() => act("hide", report.record_label, `reports/${report.id}/hide/`, (reason) => ({ reason }), { danger: true })}
                    >
                      <IconEyeOff aria-hidden className="size-4" />
                      {t("takedowns.hide")}
                    </RowButton>
                  ) : null}
                  {report.status === "open" || report.status === "reviewing" ? (
                    <>
                      <RowButton onClick={() => triage(report, "actioned", "done", true)}>{t("takedowns.done")}</RowButton>
                      <RowButton onClick={() => triage(report, "dismissed", "dismiss")}>{t("takedowns.dismiss")}</RowButton>
                    </>
                  ) : (
                    <RowButton onClick={() => triage(report, "open", "reopen", true)}>{t("takedowns.reopen")}</RowButton>
                  )}
                </div>
              </li>
            ))}
          </Rows>
        )}
      </ResourceView>
      <Notice>{t("takedowns.warning")}</Notice>
      <ReasonDialog request={request} onClose={() => setRequest(null)} />
    </StewardshipPage>
  );
}
