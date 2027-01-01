"use client";

import {
  IconAlertOctagon,
  IconCheck,
  IconCircleCheck,
  IconCopy,
  IconFlag,
  IconGauge,
  IconHourglass,
  IconQuestionMark,
  IconQuote,
  IconScale,
  type Icon,
} from "@tabler/icons-react";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { FilterChip } from "@/components/filter-chip";
import { Button } from "@/components/ui/button";
import { getPublicApiUrl } from "@/lib/api-base";
import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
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

const FLAG_ICON: Record<string, Icon> = {
  sensitive_content: IconAlertOctagon,
  contradiction: IconScale,
  questionable_source: IconQuote,
  suspected_duplicate: IconCopy,
  low_confidence: IconGauge,
  stale_review: IconHourglass,
  other: IconQuestionMark,
};

interface Person {
  username: string;
  name: string;
}

interface Flag {
  id: string;
  flag_type: string;
  reason: string;
  entity: { id: string; name: string };
  flagged_by: Person;
  created_at: string;
  resolved_by: Person | null;
  resolved_at: string | null;
}

interface FlagData {
  count: number;
  by_type: Record<string, number>;
  results: Flag[];
}

export function FlagInbox() {
  const locale = useLocale();
  const t = useTranslations("adminInsights");
  const { data: session } = useSession();
  const { params, page, set } = useQuery();
  const resolved = params.get("state") === "resolved";
  const type = params.get("type") ?? "";
  const query = new URLSearchParams({
    limit: String(PAGE_SIZE),
    offset: String((page - 1) * PAGE_SIZE),
    state: resolved ? "resolved" : "open",
  });
  if (type) query.set("type", type);
  const state = useInsights<FlagData>(`flags/?${query}`);
  const [pending, setPending] = useState<string | null>(null);

  const resolve = async (id: string) => {
    setPending(id);
    try {
      await apiFetchJson(`${getPublicApiUrl()}/data/review-flags/${id}/resolve/`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session?.accessToken}` },
      });
      toast.success(t("flags.resolvedToast"));
      state.reload();
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("flags.resolveFailed")));
    } finally {
      setPending(null);
    }
  };

  return (
    <InsightsPage section="flags">
      <div role="group" aria-label={t("flags.stateLabel")} className="flex flex-wrap gap-2">
        <FilterChip icon={IconFlag} active={!resolved} onClick={() => set({ state: null })}>
          {t("flags.open")}
        </FilterChip>
        <FilterChip icon={IconCircleCheck} active={resolved} onClick={() => set({ state: "resolved" })}>
          {t("flags.resolved")}
        </FilterChip>
      </div>
      <Async state={state}>
        {(data) => (
          <>
            <div role="group" aria-label={t("flags.typeLabel")} className="flex flex-wrap gap-2">
              <FilterChip icon={IconFlag} active={!type} onClick={() => set({ type: null })}>
                {t("all")}
              </FilterChip>
              {Object.entries(data.by_type)
                .filter(([key, n]) => n > 0 || key === type)
                .map(([key, n]) => (
                  <FilterChip
                    key={key}
                    icon={FLAG_ICON[key] ?? IconFlag}
                    active={type === key}
                    count={n}
                    onClick={() => set({ type: key })}
                  >
                    {t(`flags.types.${key}`)}
                  </FilterChip>
                ))}
            </div>
            {data.results.length === 0 ? (
              <EmptyState
                icon={IconCircleCheck}
                title={t("flags.emptyTitle")}
                body={t("flags.empty")}
              />
            ) : (
              <>
                <Rows>
                  {data.results.map((flag) => (
                    <Row
                      key={flag.id}
                      icon={FLAG_ICON[flag.flag_type] ?? IconFlag}
                      tone={
                        resolved
                          ? "success"
                          : flag.flag_type === "sensitive_content"
                            ? "danger"
                            : "action"
                      }
                      title={flag.entity.name}
                      href={`/knowledge/entity/view/${flag.entity.id}`}
                      aside={
                        resolved ? null : (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={pending !== null}
                            onClick={() => resolve(flag.id)}
                            className="h-11"
                          >
                            <IconCheck aria-hidden className="size-4" />
                            {t("flags.resolve")}
                          </Button>
                        )
                      }
                    >
                      <Pill tone={flag.flag_type === "sensitive_content" ? "danger" : "neutral"}>
                        {t(`flags.types.${flag.flag_type}`)}
                      </Pill>
                      {flag.reason ? <p className="text-sm break-words">{flag.reason}</p> : null}
                      <p className="text-sm text-muted-foreground">
                        {t("flags.raisedBy", {
                          name: flag.flagged_by.name,
                          date: formatDay(locale, flag.created_at),
                        })}
                        {flag.resolved_by && flag.resolved_at
                          ? ` · ${t("flags.resolvedBy", {
                              name: flag.resolved_by.name,
                              date: formatDay(locale, flag.resolved_at),
                            })}`
                          : ""}
                      </p>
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
