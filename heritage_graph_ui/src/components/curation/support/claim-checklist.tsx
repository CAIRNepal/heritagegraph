"use client";

import {
  IconCheck,
  IconCopy,
  IconListCheck,
  IconMinus,
  IconX,
  type Icon,
} from "@tabler/icons-react";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { dataApiPath } from "@/lib/api-paths";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { buildClaims, previousRevision, revisionUnderReview } from "../review-data";
import { useReviewRecord } from "../use-review-record";
import { useSupportAction, useSupportResource, type ClaimState } from "./support-api";
import { ActionError, EmptyNote, Loaded, SupportSection } from "./support-shell";

const STATES: { state: ClaimState; icon: Icon; active: string }[] = [
  { state: "supported", icon: IconCheck, active: "border-success bg-success/10 text-success" },
  {
    state: "unsupported",
    icon: IconX,
    active: "border-destructive bg-destructive/10 text-destructive",
  },
  { state: "not_checked", icon: IconMinus, active: "border-foreground bg-muted text-foreground" },
];

interface ClaimChecklistProps {
  entityId: string;
  /** Receives the suggested feedback; without it the reviewer can copy the text. */
  onSuggestFeedback?: (text: string) => void;
}

/** Feature 2: mark each claim. It suggests feedback and never picks a verdict. */
export function ClaimChecklist({ entityId, onSuggestFeedback }: ClaimChecklistProps) {
  const t = useTranslations("reviewSupport");
  const { data: session } = useSession();
  const { record, error: recordError, retry: retryRecord } = useReviewRecord(
    entityId,
    session?.accessToken,
    t("claims.loadError"),
  );
  const saved = useSupportResource<{ revision_id: string; checks: Record<string, ClaimState> }>(
    `${dataApiPath("review-support", entityId, "claims")}/`,
  );
  const { run, busy, error } = useSupportAction();
  const [copied, setCopied] = useState(false);

  return (
    <Loaded
      load={recordError ? { status: "error", message: recordError } : saved.load}
      retry={() => {
        retryRecord();
        saved.retry();
      }}
    >
      {({ checks }) => {
        if (!record) return <Loaded load={{ status: "loading" }} retry={retryRecord}>{() => null}</Loaded>;
        const revision = revisionUnderReview(record);
        const { claims } = revision
          ? buildClaims(revision.data, previousRevision(record)?.data ?? null, null)
          : { claims: [] };
        const unsupported = claims.filter((c) => checks[c.key] === "unsupported");
        const unchecked = claims.filter((c) => (checks[c.key] ?? "not_checked") === "not_checked");
        const suggestion = unsupported.length
          ? t("claims.suggestion", { claims: unsupported.map((c) => c.label).join(", ") })
          : "";

        return (
          <SupportSection icon={IconListCheck} title={t("claims.title")} description={t("claims.description")}>
            {claims.length === 0 ? (
              <EmptyNote icon={IconListCheck}>{t("claims.empty")}</EmptyNote>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  {t("claims.progress", {
                    done: claims.length - unchecked.length,
                    total: claims.length,
                  })}
                </p>
                <ul className="divide-y divide-border border border-border">
                  {claims.map((claim) => {
                    const current = checks[claim.key] ?? "not_checked";
                    return (
                      <li key={claim.key} className="space-y-2 p-3">
                        <p className="text-sm font-medium text-foreground">{claim.label}</p>
                        <p className="text-sm break-words text-muted-foreground">{claim.value}</p>
                        <div role="group" aria-label={claim.label} className="flex flex-wrap gap-2">
                          {STATES.map(({ state, icon: StateIcon, active }) => (
                            <button
                              key={state}
                              type="button"
                              aria-pressed={current === state}
                              disabled={busy}
                              onClick={() =>
                                run("PUT", `${dataApiPath("review-support", entityId, "claims")}/`, {
                                  revision_id: revision?.revision_id,
                                  checks: { [claim.key]: state },
                                })
                              }
                              className={cn(
                                "inline-flex h-11 items-center gap-1.5 border px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                                current === state
                                  ? active
                                  : "border-border bg-card text-foreground hover:border-foreground",
                              )}
                            >
                              <StateIcon aria-hidden className="size-4" />
                              {t(`claims.states.${state}`)}
                            </button>
                          ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            {suggestion ? (
              <div className="space-y-2 border border-border bg-muted p-3">
                <p className="text-sm font-medium text-foreground">{t("claims.suggestedTitle")}</p>
                <p className="text-sm break-words text-foreground">{suggestion}</p>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() => {
                    if (onSuggestFeedback) onSuggestFeedback(suggestion);
                    else void navigator.clipboard.writeText(suggestion).then(() => setCopied(true));
                  }}
                >
                  <IconCopy aria-hidden className="size-4" />
                  {t(onSuggestFeedback ? "claims.use" : copied ? "claims.copied" : "claims.copy")}
                </Button>
              </div>
            ) : null}
            <ActionError message={error} />
          </SupportSection>
        );
      }}
    </Loaded>
  );
}
