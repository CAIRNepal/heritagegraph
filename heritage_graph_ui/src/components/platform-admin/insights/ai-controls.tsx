"use client";

import {
  IconAlertTriangle,
  IconCpu,
  IconPlayerPause,
  IconPlayerPlay,
  IconWorld,
} from "@tabler/icons-react";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { formatDay } from "@/lib/contribution-stage";

import { Async, InsightsPage, Pill, Row, Rows, insightsUrl, useInsights } from "./shared";

interface AiData {
  enabled: boolean;
  anonymous_enabled: boolean;
  reason: string;
  forced_off: boolean;
  updated_at: string | null;
  counters_reliable: boolean;
  spend: {
    assistant_today: number;
    assistant_daily_cap: number;
    story_today: number;
    story_daily_cap: number;
    pretelling_month: number;
    pretelling_monthly_cap: number;
  };
}

const usd = (n: number) => `$${n.toFixed(2)}`;

function Spend({ label, spent, cap }: { label: string; spent: number; cap: number }) {
  const t = useTranslations("adminInsights");
  const share = cap > 0 ? Math.min(100, (spent / cap) * 100) : 0;
  return (
    <div className="space-y-1.5 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-sans text-base font-medium">{label}</h3>
        <p className="text-sm tabular-nums">
          {cap > 0
            ? t("ai.spendOf", { spent: usd(spent), cap: usd(cap) })
            : t("ai.noCap", { spent: usd(spent) })}
        </p>
      </div>
      <Progress value={share} aria-label={label} />
    </div>
  );
}

function Controls({ data, reload }: { data: AiData; reload: () => void }) {
  const locale = useLocale();
  const t = useTranslations("adminInsights");
  const { data: session } = useSession();
  const [reason, setReason] = useState("");
  const [change, setChange] = useState<{ enabled: boolean; anonymous_enabled: boolean } | null>(
    null,
  );

  const save = async () => {
    if (!change) return;
    try {
      await apiFetchJson(insightsUrl("ai/"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${session?.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...change, reason }),
      });
      toast.success(t("ai.saved"));
      setChange(null);
      setReason("");
      reload();
    } catch (err) {
      toast.error(getApiErrorMessage(err, t("ai.saveFailed")));
    }
  };

  return (
    <>
      <Rows>
        <Row
          icon={data.enabled ? IconPlayerPlay : IconPlayerPause}
          tone={data.enabled ? "success" : "danger"}
          title={t("ai.assistant")}
          aside={
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={data.forced_off}
              onClick={() =>
                setChange({ enabled: !data.enabled, anonymous_enabled: data.anonymous_enabled })
              }
            >
              {data.enabled ? t("ai.turnOff") : t("ai.turnOn")}
            </Button>
          }
        >
          <Pill tone={data.enabled ? "success" : "danger"}>
            {data.enabled ? t("ai.on") : t("ai.off")}
          </Pill>
          {data.reason ? <p className="text-sm">{t("ai.reasonNow", { reason: data.reason })}</p> : null}
          {data.forced_off ? <p className="text-sm text-muted-foreground">{t("ai.forcedOff")}</p> : null}
          {data.updated_at ? (
            <p className="text-sm text-muted-foreground">
              {t("ai.changed", { date: formatDay(locale, data.updated_at) })}
            </p>
          ) : null}
        </Row>
        <Row
          icon={IconWorld}
          tone={data.anonymous_enabled ? "success" : "action"}
          title={t("ai.anonymous")}
          aside={
            <Button
              type="button"
              variant="outline"
              className="h-11"
              disabled={data.forced_off}
              onClick={() =>
                setChange({ enabled: data.enabled, anonymous_enabled: !data.anonymous_enabled })
              }
            >
              {data.anonymous_enabled ? t("ai.restrict") : t("ai.allow")}
            </Button>
          }
        >
          <Pill tone={data.anonymous_enabled ? "success" : "action"}>
            {data.anonymous_enabled ? t("ai.everyone") : t("ai.signedInOnly")}
          </Pill>
        </Row>
      </Rows>

      <section className="border border-border bg-card">
        <h2 className="flex items-center gap-2 border-b border-border p-4 font-serif text-xl font-semibold">
          <IconCpu aria-hidden className="size-5" />
          {t("ai.spendTitle")}
        </h2>
        <div className="divide-y divide-border">
          <Spend
            label={t("ai.assistantToday")}
            spent={data.spend.assistant_today}
            cap={data.spend.assistant_daily_cap}
          />
          <Spend
            label={t("ai.storyToday")}
            spent={data.spend.story_today}
            cap={data.spend.story_daily_cap}
          />
          <Spend
            label={t("ai.pretelling")}
            spent={data.spend.pretelling_month}
            cap={data.spend.pretelling_monthly_cap}
          />
        </div>
        <p className="border-t border-border p-4 text-sm text-muted-foreground">{t("ai.capsNote")}</p>
        {data.counters_reliable ? null : (
          <p className="flex gap-2 border-t border-border p-4 text-sm">
            <IconAlertTriangle aria-hidden className="size-5 shrink-0 text-destructive" />
            {t("ai.noSharedCache")}
          </p>
        )}
      </section>

      <ConfirmActionDialog
        open={change !== null}
        onOpenChange={(open) => !open && setChange(null)}
        title={t("ai.confirmTitle")}
        description={
          change ? (
            <div className="space-y-3">
              <p>
                {change.enabled
                  ? change.anonymous_enabled
                    ? t("ai.willEveryone")
                    : t("ai.willSignedIn")
                  : t("ai.willOff")}
              </p>
              <Input
                value={reason}
                maxLength={300}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t("ai.reason")}
                aria-label={t("ai.reason")}
              />
            </div>
          ) : null
        }
        confirmLabel={t("ai.confirm")}
        cancelLabel={t("ai.cancel")}
        onConfirm={save}
      />
    </>
  );
}

export function AiControls() {
  const state = useInsights<AiData>("ai/");
  return (
    <InsightsPage section="ai">
      <Async state={state}>{(data) => <Controls data={data} reload={state.reload} />}</Async>
    </InsightsPage>
  );
}
