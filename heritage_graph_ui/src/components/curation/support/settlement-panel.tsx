"use client";

import {
  IconCheck,
  IconEyeOff,
  IconGavel,
  IconHourglass,
  IconUserOff,
  IconX,
} from "@tabler/icons-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";

import { dataApiPath } from "@/lib/api-paths";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDay } from "@/lib/contribution-stage";

import { ReasonCodeSelect } from "./reason-codes";
import {
  useSupportAction,
  useSupportSummary,
  type SettlementSide,
  type SupportSummary,
} from "./support-api";
import { ActionError, EmptyNote, Loaded, SupportSection } from "./support-shell";

const CONFLICT_CHOICES = ["supersedes", "coexist", "existing_stands", "refines", "disputed"] as const;

/** Feature 13: what a second reviewer may know before recording a verdict. */
export function BlindReviewNotice({ entityId }: { entityId: string }) {
  const t = useTranslations("reviewSupport");
  const { load, retry } = useSupportSummary(entityId);
  return (
    <Loaded load={load} retry={retry}>
      {(data) =>
        data.blind.first_review_hidden ? (
          <div className="flex items-start gap-3 border border-border bg-secondary p-4 text-secondary-foreground">
            <IconEyeOff aria-hidden className="size-5 shrink-0" />
            <div>
              <p className="text-sm font-medium">{t("blind.title")}</p>
              <p className="mt-1 text-sm">{t("blind.body")}</p>
            </div>
          </div>
        ) : null
      }
    </Loaded>
  );
}

function Side({ side }: { side: SettlementSide }) {
  const t = useTranslations("reviewSupport");
  const locale = useLocale();
  const rejected = side.verdict === "reject";
  const VerdictIcon = rejected ? IconX : IconCheck;
  const unsupported = Object.entries(side.claims ?? {})
    .filter(([, state]) => state === "unsupported")
    .map(([key]) => key.replace(/_/g, " "));
  return (
    <li className="space-y-2 border border-border p-3 text-sm">
      <p
        className={
          rejected
            ? "flex items-center gap-2 font-medium text-destructive"
            : "flex items-center gap-2 font-medium text-success"
        }
      >
        <VerdictIcon aria-hidden className="size-4" />
        {t(rejected ? "settle.rejected" : "settle.approved", { name: side.reviewer.name })}
      </p>
      <p className="text-muted-foreground">
        {formatDay(locale, side.created_at)}
        {side.reason_code ? ` · ${t(`reasons.codes.${side.reason_code}`)}` : ""}
      </p>
      <p className="break-words whitespace-pre-wrap text-foreground">
        {side.feedback || t("settle.noFeedback")}
      </p>
      {side.internal_note ? (
        <p className="break-words text-muted-foreground">
          {t("settle.internalNote", { note: side.internal_note })}
        </p>
      ) : null}
      {unsupported.length ? (
        <p className="text-muted-foreground">
          {t("settle.unsupported", { claims: unsupported.join(", ") })}
        </p>
      ) : null}
    </li>
  );
}

function SettleForm({
  entityId,
  needsConflict,
}: {
  entityId: string;
  needsConflict: boolean;
}) {
  const t = useTranslations("reviewSupport");
  const { run, busy, error } = useSupportAction();
  const [verdict, setVerdict] = useState<"accept" | "reject" | null>(null);
  const [feedback, setFeedback] = useState("");
  const [reason, setReason] = useState("");
  const [conflict, setConflict] = useState("");
  const feedbackId = useId();
  const conflictId = useId();
  const ready = feedback.trim() !== "" && (!needsConflict || conflict !== "");

  const confirm = async () => {
    await run("POST", `${dataApiPath("review-support", entityId, "settlement")}/`, {
      verdict,
      feedback,
      reason_code: reason,
      conflict_handling: conflict || "not_applicable",
    });
    setVerdict(null);
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <label htmlFor={feedbackId} className="text-sm font-medium text-foreground">
          {t("settle.feedback")}
        </label>
        <Textarea
          id={feedbackId}
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          rows={3}
        />
      </div>
      <ReasonCodeSelect value={reason} onChange={setReason} />
      {needsConflict ? (
        <div className="space-y-1">
          <label htmlFor={conflictId} className="text-sm font-medium text-foreground">
            {t("settle.conflict")}
          </label>
          <Select value={conflict} onValueChange={setConflict}>
            <SelectTrigger id={conflictId} className="h-11! w-full">
              <SelectValue placeholder={t("settle.conflictChoose")} />
            </SelectTrigger>
            <SelectContent>
              {CONFLICT_CHOICES.map((c) => (
                <SelectItem key={c} value={c}>
                  {t(`settle.conflicts.${c}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <ActionError message={error} />
      <div className="flex flex-wrap gap-3">
        <Button type="button" className="h-11" disabled={!ready || busy} onClick={() => setVerdict("accept")}>
          <IconCheck aria-hidden className="size-4" />
          {t("settle.accept")}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-11"
          disabled={!ready || busy}
          onClick={() => setVerdict("reject")}
        >
          <IconX aria-hidden className="size-4" />
          {t("settle.reject")}
        </Button>
      </div>
      <ConfirmActionDialog
        open={verdict !== null}
        onOpenChange={(open) => !open && setVerdict(null)}
        title={t(verdict === "reject" ? "settle.rejectTitle" : "settle.acceptTitle")}
        description={t("settle.final")}
        confirmLabel={t(verdict === "reject" ? "settle.reject" : "settle.accept")}
        confirmVariant={verdict === "reject" ? "destructive" : "default"}
        cancelLabel={t("cancel")}
        onConfirm={confirm}
        isPending={busy}
      />
    </div>
  );
}

function Body({ entityId, data }: { entityId: string; data: SupportSummary }) {
  const t = useTranslations("reviewSupport");
  const settlement = data.settlement;
  if (!settlement) return null;
  return (
    <SupportSection icon={IconGavel} title={t("settle.title")} description={t("settle.description")}>
      {settlement.decisions.length ? (
        <ul className="grid gap-3 md:grid-cols-2">
          {settlement.decisions.map((side) => (
            <Side key={side.id} side={side} />
          ))}
        </ul>
      ) : null}
      {settlement.eligible_curators === 0 ? (
        <EmptyNote icon={IconUserOff}>{t("settle.noCurator")}</EmptyNote>
      ) : null}
      {settlement.can_settle ? (
        <SettleForm entityId={entityId} needsConflict={settlement.needs_conflict_handling} />
      ) : settlement.eligible_curators > 0 ? (
        <EmptyNote icon={IconHourglass}>{t("settle.waiting")}</EmptyNote>
      ) : null}
    </SupportSection>
  );
}

/** Feature 15: both reasons, and the expert curator's final decision. */
export function SettlementPanel({ entityId }: { entityId: string }) {
  const { load, retry } = useSupportSummary(entityId);
  return (
    <Loaded load={load} retry={retry}>
      {(data) => <Body entityId={entityId} data={data} />}
    </Loaded>
  );
}
