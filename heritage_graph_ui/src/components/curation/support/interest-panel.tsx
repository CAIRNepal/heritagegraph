"use client";

import { IconUserExclamation, IconUserOff } from "@tabler/icons-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";

import { dataApiPath } from "@/lib/api-paths";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatDay } from "@/lib/contribution-stage";

import { useSupportAction, useSupportSummary } from "./support-api";
import { ActionError, Loaded, SupportSection } from "./support-shell";

/** Feature 18: say you are connected to a record, and step back from it. */
export function InterestPanel({ entityId }: { entityId: string }) {
  const t = useTranslations("reviewSupport");
  const locale = useLocale();
  const { load, retry } = useSupportSummary(entityId);
  const { run, busy, error } = useSupportAction();
  const [reason, setReason] = useState("");
  const [confirming, setConfirming] = useState<"declare" | "withdraw" | null>(null);
  const reasonId = useId();
  const url = `${dataApiPath("review-support", entityId, "interest")}/`;

  const confirm = async () => {
    const ok =
      confirming === "declare"
        ? await run("POST", url, { reason })
        : await run("DELETE", url);
    if (ok) setReason("");
    setConfirming(null);
  };

  return (
    <Loaded load={load} retry={retry}>
      {(data) => (
        <SupportSection
          icon={IconUserExclamation}
          title={t("interest.title")}
          description={t("interest.description")}
        >
          {data.declaration ? (
            <div className="space-y-2 border border-warning bg-warning-soft p-3 text-warning-on-soft">
              <p className="flex items-center gap-2 text-sm font-medium">
                <IconUserOff aria-hidden className="size-4" />
                {t("interest.declared", {
                  date: formatDay(locale, data.declaration.created_at),
                })}
              </p>
              {data.declaration.reason ? (
                <p className="text-sm break-words">{data.declaration.reason}</p>
              ) : null}
              <Button
                type="button"
                variant="outline"
                className="h-11"
                disabled={busy}
                onClick={() => setConfirming("withdraw")}
              >
                {t("interest.withdraw")}
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <label htmlFor={reasonId} className="text-sm font-medium text-foreground">
                {t("interest.reasonLabel")}
              </label>
              <Textarea
                id={reasonId}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
              />
              <p className="text-xs text-muted-foreground">{t("interest.reasonPrivacy")}</p>
              <Button
                type="button"
                variant="outline"
                className="h-11"
                disabled={busy}
                onClick={() => setConfirming("declare")}
              >
                <IconUserExclamation aria-hidden className="size-4" />
                {t("interest.declare")}
              </Button>
            </div>
          )}

          {data.declarations?.length ? (
            <div>
              <h3 className="text-sm font-medium text-foreground">{t("interest.others")}</h3>
              <ul className="mt-2 divide-y divide-border border border-border">
                {data.declarations.map((d) => (
                  <li key={`${d.reviewer.id}-${d.created_at}`} className="space-y-1 p-3 text-sm">
                    <p className="text-foreground">
                      <span className="font-medium">{d.reviewer.name}</span>
                      <span className="text-muted-foreground">
                        {" · "}
                        {formatDay(locale, d.created_at)}
                        {d.withdrawn_at
                          ? ` · ${t("interest.withdrawnOn", { date: formatDay(locale, d.withdrawn_at) })}`
                          : ""}
                      </span>
                    </p>
                    {d.reason ? <p className="break-words text-muted-foreground">{d.reason}</p> : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <ActionError message={error} />
          <ConfirmActionDialog
            open={confirming !== null}
            onOpenChange={(open) => !open && setConfirming(null)}
            title={t(confirming === "withdraw" ? "interest.withdrawTitle" : "interest.declareTitle")}
            description={t(confirming === "withdraw" ? "interest.withdrawBody" : "interest.declareBody")}
            confirmLabel={t(confirming === "withdraw" ? "interest.withdraw" : "interest.declare")}
            cancelLabel={t("cancel")}
            onConfirm={confirm}
            isPending={busy}
          />
        </SupportSection>
      )}
    </Loaded>
  );
}
