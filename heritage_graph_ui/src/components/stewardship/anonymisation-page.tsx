"use client";

import { IconCircleCheck, IconCircleX, IconClock, IconUserOff } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { FilterChip } from "@/components/filter-chip";
import { getApiErrorMessage } from "@/lib/api-client";

import { ChipRow, Notice, PAGE_SIZE, type Page, ReasonDialog, type ReasonRequest, ResourceView, RowButton, Rows, StewardshipPage, Tag, query, useDates, useResource, useStewardshipApi } from "./shared";

interface AnonymisationRequest {
  id: string;
  username: string | null;
  close_account: boolean;
  note: string;
  status: string;
  created_at: string;
  decided_at: string | null;
}

interface Preview {
  username: string;
  pseudonym: string;
  records: number;
  assertions: number;
  close_account: boolean;
  api_tokens: number;
}

const VIEWS = [
  { key: "pending", icon: IconClock },
  { key: "done", icon: IconCircleCheck },
  { key: "cancelled", icon: IconCircleX },
];

/** For the signed-in person: ask to have their own name removed. */
export function AnonymisationRequestCard() {
  const t = useTranslations("stewardship");
  const { call } = useStewardshipApi();
  const { day } = useDates();
  const mine = useResource<{ pending: AnonymisationRequest | null }>("anonymisation/mine/");
  const [request, setRequest] = useState<ReasonRequest | null>(null);
  const [close, setClose] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = mine.data?.pending;

  const cancel = async () => {
    setError(null);
    try {
      await call("anonymisation/mine/", "DELETE");
      mine.reload();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  return (
    <section className="space-y-3 border border-border bg-card p-4 sm:p-5">
      <h2 className="flex items-center gap-2 font-serif text-2xl font-semibold">
        <IconUserOff aria-hidden className="size-5" />
        {t("anonymisation.mineTitle")}
      </h2>
      <p className="max-w-2xl text-sm text-muted-foreground">{t("anonymisation.mineBody")}</p>
      {mine.error || error ? (
        <p role="alert" className="text-sm text-destructive">
          {mine.error ?? error}
        </p>
      ) : null}
      {pending ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm">{t("anonymisation.waiting", { date: day(pending.created_at) })}</p>
          <RowButton onClick={() => void cancel()}>{t("anonymisation.withdraw")}</RowButton>
        </div>
      ) : mine.data ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={close} onChange={(e) => setClose(e.target.checked)} className="size-4 accent-primary" />
            {t("anonymisation.alsoClose")}
          </label>
          <RowButton
            danger
            onClick={() =>
              setRequest({
                title: t("anonymisation.askTitle"),
                body: t("anonymisation.irreversible"),
                confirm: t("anonymisation.ask"),
                danger: true,
                optional: true,
                label: t("anonymisation.noteLabel"),
                run: async (note) => {
                  await call("anonymisation/mine/", "POST", { close_account: close, note });
                  mine.reload();
                },
              })
            }
          >
            {t("anonymisation.ask")}
          </RowButton>
        </div>
      ) : null}
      <ReasonDialog request={request} onClose={() => setRequest(null)} />
    </section>
  );
}

export function AnonymisationPage() {
  const t = useTranslations("stewardship");
  const { call } = useStewardshipApi();
  const { day } = useDates();
  const [view, setView] = useState("pending");
  const [page, setPage] = useState(1);
  const [request, setRequest] = useState<ReasonRequest | null>(null);
  const [previews, setPreviews] = useState<Record<string, Preview>>({});
  const [error, setError] = useState<string | null>(null);
  const resource = useResource<Page<AnonymisationRequest>>(
    `anonymisation/${query({ status: view, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE })}`,
  );
  const rows = resource.data?.results ?? [];

  const dryRun = async (id: string) => {
    setError(null);
    try {
      const preview = await call<Preview>(`anonymisation/${id}/preview/`, "POST");
      setPreviews((p) => ({ ...p, [id]: preview }));
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const execute = (id: string, preview: Preview) =>
    setRequest({
      title: t("anonymisation.runTitle", { name: preview.username }),
      body: <strong className="text-destructive">{t("anonymisation.irreversible")}</strong>,
      label: t("anonymisation.typeName", { name: preview.username }),
      confirm: t("anonymisation.run"),
      singleLine: true,
      danger: true,
      run: async (confirm_username) => {
        await call(`anonymisation/${id}/execute/`, "POST", { confirm_username });
        resource.reload();
      },
    });

  return (
    <StewardshipPage page="anonymisation">
      <Notice>{t("anonymisation.irreversible")}</Notice>
      <ChipRow label={t("anonymisation.filterLabel")}>
        {VIEWS.map((v) => (
          <FilterChip key={v.key} icon={v.icon} active={view === v.key} onClick={() => { setView(v.key); setPage(1); }}>
            {t(`anonymisation.views.${v.key}`)}
          </FilterChip>
        ))}
      </ChipRow>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <ResourceView
        resource={resource}
        rows={rows.length}
        emptyTitle={t("anonymisation.emptyTitle")}
        emptyBody={t("anonymisation.emptyBody")}
        total={resource.data?.count}
        page={page}
        onPage={setPage}
      >
        <Rows label={t("pages.anonymisation.title")}>
          {rows.map((row) => {
            const preview = previews[row.id];
            return (
              <li key={row.id} className="space-y-3 p-4">
                <div className="space-y-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-medium break-all">{row.username ?? t("deletedAccount")}</span>
                    {row.close_account ? <Tag tone="warning">{t("anonymisation.closes")}</Tag> : null}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {t("anonymisation.asked", { date: day(row.created_at) })}
                  </p>
                  {row.note ? <p className="text-sm break-words">{row.note}</p> : null}
                </div>
                {preview && row.status === "pending" ? (
                  <dl className="grid grid-cols-2 gap-px border border-border bg-border text-sm sm:grid-cols-4">
                    {(
                      [
                        ["pseudonym", preview.pseudonym],
                        ["records", preview.records],
                        ["assertions", preview.assertions],
                        ["tokens", preview.close_account ? preview.api_tokens : 0],
                      ] as const
                    ).map(([key, value]) => (
                      <div key={key} className="bg-card p-3">
                        <dt className="text-muted-foreground">{t(`anonymisation.preview.${key}`)}</dt>
                        <dd className="mt-1 font-medium break-all">{value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                {row.status === "pending" ? (
                  <div className="flex flex-wrap gap-2">
                    <RowButton onClick={() => void dryRun(row.id)}>{t("anonymisation.dryRun")}</RowButton>
                    {preview ? (
                      <RowButton danger onClick={() => execute(row.id, preview)}>
                        {t("anonymisation.run")}
                      </RowButton>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </Rows>
      </ResourceView>
      <AnonymisationRequestCard />
      <ReasonDialog request={request} onClose={() => setRequest(null)} />
    </StewardshipPage>
  );
}
