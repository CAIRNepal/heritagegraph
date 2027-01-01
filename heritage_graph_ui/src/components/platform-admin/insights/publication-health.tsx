"use client";

import {
  IconCircleCheck,
  IconClock,
  IconListDetails,
  IconRefresh,
  IconX,
} from "@tabler/icons-react";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { FilterChip } from "@/components/filter-chip";
import { Button } from "@/components/ui/button";
import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { formatDay } from "@/lib/contribution-stage";
import { cn } from "@/lib/utils";

import {
  Async,
  EmptyState,
  InsightsPage,
  PAGE_SIZE,
  Pager,
  Pill,
  Row,
  Rows,
  insightsUrl,
  useInsights,
  useQuery,
} from "./shared";

interface OutboxRow {
  id: string;
  subject_uri: string;
  operation_label: string;
  attempts: number;
  last_error: string;
  created_at: string;
}

interface PublicationData {
  count: number;
  counts: { failed: number; waiting: number };
  last_processed_at: string | null;
  results: OutboxRow[];
}

export function PublicationHealth() {
  const locale = useLocale();
  const t = useTranslations("adminInsights");
  const { data: session } = useSession();
  const { params, page, set } = useQuery();
  const filter = params.get("state") ?? "";
  const state = useInsights<PublicationData>(
    `publication/?state=${filter}&limit=${PAGE_SIZE}&offset=${(page - 1) * PAGE_SIZE}`,
  );
  const [pending, setPending] = useState<string | null>(null);

  const retry = async (id: string) => {
    setPending(id);
    try {
      const res = await apiFetchJson<{ ok: boolean }>(insightsUrl(`publication/${id}/retry/`), {
        method: "POST",
        headers: { Authorization: `Bearer ${session?.accessToken}` },
      });
      if (res.ok) toast.success(t("publication.retryOk"));
      else toast.error(t("publication.retryFailed"));
      state.reload();
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("publication.retryFailed")));
    } finally {
      setPending(null);
    }
  };

  return (
    <InsightsPage section="publication">
      <Async state={state}>
        {(data) => {
          const behind = data.counts.failed + data.counts.waiting;
          return (
            <>
              <p className="flex items-start gap-3 border border-border bg-card p-4 text-sm">
                {behind ? (
                  <IconX aria-hidden className="size-5 shrink-0 text-destructive" />
                ) : (
                  <IconCircleCheck aria-hidden className="size-5 shrink-0 text-success" />
                )}
                <span>
                  {behind ? t("publication.behind", { count: behind }) : t("publication.healthy")}
                  {data.last_processed_at
                    ? ` ${t("publication.lastOk", { date: formatDay(locale, data.last_processed_at) })}`
                    : ""}
                </span>
              </p>
              <div role="group" aria-label={t("publication.stateLabel")} className="flex flex-wrap gap-2">
                <FilterChip
                  icon={IconListDetails}
                  active={!filter}
                  count={behind}
                  onClick={() => set({ state: null })}
                >
                  {t("all")}
                </FilterChip>
                <FilterChip
                  icon={IconX}
                  active={filter === "failed"}
                  count={data.counts.failed}
                  onClick={() => set({ state: "failed" })}
                >
                  {t("publication.failed")}
                </FilterChip>
                <FilterChip
                  icon={IconClock}
                  active={filter === "waiting"}
                  count={data.counts.waiting}
                  onClick={() => set({ state: "waiting" })}
                >
                  {t("publication.waiting")}
                </FilterChip>
              </div>
              {data.results.length === 0 ? (
                <EmptyState
                  icon={IconCircleCheck}
                  title={t("publication.emptyTitle")}
                  body={t("publication.empty")}
                />
              ) : (
                <>
                  <Rows>
                    {data.results.map((row) => (
                      <Row
                        key={row.id}
                        icon={row.attempts ? IconX : IconClock}
                        tone={row.attempts ? "danger" : "action"}
                        title={row.subject_uri || t("publication.noSubject")}
                        aside={
                          <Button
                            type="button"
                            variant="outline"
                            className="h-11"
                            disabled={pending !== null}
                            onClick={() => retry(row.id)}
                          >
                            <IconRefresh
                              aria-hidden
                              className={cn(
                                "size-4",
                                pending === row.id && "animate-spin motion-reduce:animate-none",
                              )}
                            />
                            {t("publication.retry")}
                          </Button>
                        }
                      >
                        <div className="flex flex-wrap gap-1.5">
                          <Pill>{row.operation_label}</Pill>
                          <Pill tone={row.attempts ? "danger" : "action"}>
                            {t("publication.attempts", { count: row.attempts })}
                          </Pill>
                          <Pill icon={IconClock}>{formatDay(locale, row.created_at)}</Pill>
                        </div>
                        {row.last_error ? (
                          <p className="font-mono text-xs break-all text-muted-foreground">
                            {row.last_error}
                          </p>
                        ) : null}
                      </Row>
                    ))}
                  </Rows>
                  <Pager total={data.count} busy={state.busy} />
                </>
              )}
            </>
          );
        }}
      </Async>
    </InsightsPage>
  );
}
