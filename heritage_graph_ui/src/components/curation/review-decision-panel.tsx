"use client";

import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconArrowRight,
  IconCircleCheck,
  IconCircleX,
  IconLoader2,
  IconScale,
  IconShieldQuestion,
  type Icon,
} from "@tabler/icons-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useUserRoles } from "@/hooks/use-user-roles";
import { ApiError, apiFetchJson, getApiErrorMessage } from "@/lib/api-client";
import { legacyDataApiPath } from "@/lib/api-paths";
import { formatDay } from "@/lib/contribution-stage";
import { archivalPrimaryButton, archivalSecondaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

import { personName, type ReviewRecord, type Verdict } from "./review-data";
import { useStandingNote, useCodeLabel } from "./review-parts";
import { ReasonCodeSelect } from "./support/reason-codes";
import { useSupportSummary } from "./support/support-api";

const VERDICTS: { value: Verdict; icon: Icon; tone: string }[] = [
  { value: "accept", icon: IconCircleCheck, tone: "text-success" },
  { value: "request_changes", icon: IconArrowBackUp, tone: "text-warning" },
  { value: "reject", icon: IconCircleX, tone: "text-destructive" },
  { value: "escalate", icon: IconShieldQuestion, tone: "text-secondary-foreground" },
];
const CONFLICT_OPTIONS = ["refines", "coexist", "supersedes", "existing_stands", "disputed"] as const;
const CONFIDENCE_OPTIONS = ["certain", "likely", "uncertain", "speculative"] as const;
const METHOD_OPTIONS = [
  "source_crosscheck",
  "expert_knowledge",
  "field_verification",
  "community_consensus",
] as const;

const PENDING = ["pending_review", "pending_revision"];
const isAccept = (v: Verdict | "") => v === "accept" || v === "accept_with_edits";

export type Outcome =
  | "published"
  | "change_rejected"
  | "rejected"
  | "first_approval"
  | "sent_back"
  | "escalated"
  | "held"
  | "closed";

/** How the record was settled for this reviewer, or null while it is theirs to decide. */
export function outcomeOf(record: ReviewRecord): Outcome | null {
  if (!PENDING.includes(record.status)) {
    if (record.status === "rejected") return "rejected";
    if (record.status !== "accepted") return "closed";
    // Turning down an edit leaves the published version in place.
    return record.review_decisions[0]?.verdict === "reject" ? "change_rejected" : "published";
  }
  // A rejection that leaves the record pending waits for an expert curator.
  if (record.viewer_verdict === "reject") return "held";
  if (record.viewer_verdict === "escalate") return "escalated";
  if (record.viewer_verdict === "request_changes") return "sent_back";
  if (isAccept(record.viewer_verdict ?? "")) return "first_approval";
  return null;
}

/** What the workflow still allows, so the panel never offers a step the API refuses. */
export function allowedVerdicts(record: ReviewRecord): Verdict[] {
  const own = Boolean(record.viewer_is_author);
  if (record.status === "accepted") return own ? [] : ["reject"];
  if (record.status === "rejected") return own ? [] : ["accept"];
  if (!PENDING.includes(record.status)) return [];
  const all = VERDICTS.map((v) => v.value);
  if (own) return ["escalate"];
  if (isAccept(record.viewer_verdict ?? "")) return all.filter((v) => !isAccept(v));
  return all;
}

interface DecisionPanelProps {
  record: ReviewRecord;
  token?: string;
  next: { href: string; name: string } | null;
  backHref: string;
  onDecided: () => void;
}

export function DecisionPanel({ record, token, next, backHref, onDecided }: DecisionPanelProps) {
  const t = useTranslations("reviewWorkspace.decision");
  const [changing, setChanging] = useState(false);
  const [justDecided, setJustDecided] = useState(false);
  const outcome = outcomeOf(record);
  const allowed = allowedVerdicts(record);
  const { load } = useSupportSummary(record.entity_id);
  // A declared interest or an open dispute: the API would refuse the decision.
  const refusal = load.status === "ready" && !load.data.can_decide.allowed ? load.data.can_decide.code : null;
  const showForm = (!outcome || changing) && allowed.length > 0 && !refusal;

  return (
    <section
      id="decision"
      aria-labelledby="decision-title"
      className="scroll-mt-20 border border-border bg-card xl:sticky xl:top-20 xl:max-h-[calc(100dvh-11rem)] xl:overflow-y-auto"
    >
      {showForm ? (
        <DecisionForm
          record={record}
          token={token}
          allowed={allowed}
          onCancel={outcome ? () => setChanging(false) : undefined}
          onDecided={() => {
            setChanging(false);
            setJustDecided(true);
            onDecided();
          }}
          onStale={onDecided}
        />
      ) : outcome ? (
        <OutcomePanel
          record={record}
          outcome={outcome}
          focus={justDecided}
          next={next}
          backHref={backHref}
          onChange={allowed.length && !refusal ? () => setChanging(true) : undefined}
        />
      ) : (
        <div className="p-5">
          <h2 id="decision-title" className="font-serif text-2xl font-semibold">
            {t("title")}
          </h2>
          <p className="mt-2 text-sm">{t(refusal ? `refused.${refusal}` : "nothingToDo")}</p>
        </div>
      )}
    </section>
  );
}

const OUTCOME_ICON: Record<Outcome, { icon: Icon; tone: string }> = {
  published: { icon: IconCircleCheck, tone: "text-success" },
  change_rejected: { icon: IconCircleX, tone: "text-destructive" },
  rejected: { icon: IconCircleX, tone: "text-destructive" },
  first_approval: { icon: IconCircleCheck, tone: "text-success" },
  sent_back: { icon: IconArrowBackUp, tone: "text-warning" },
  escalated: { icon: IconShieldQuestion, tone: "text-secondary-foreground" },
  held: { icon: IconScale, tone: "text-warning" },
  closed: { icon: IconCircleX, tone: "text-muted-foreground" },
};

interface OutcomePanelProps {
  record: ReviewRecord;
  outcome: Outcome;
  focus: boolean;
  next: DecisionPanelProps["next"];
  backHref: string;
  onChange?: () => void;
}

function OutcomePanel({ record, outcome, focus, next, backHref, onChange }: OutcomePanelProps) {
  const locale = useLocale();
  const t = useTranslations("reviewWorkspace.decision");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { icon: OutcomeIcon, tone } = OUTCOME_ICON[outcome];
  const last = record.review_decisions[0];

  // The form that held focus is gone: say what happened and put "next" one Tab away.
  useEffect(() => {
    if (focus) headingRef.current?.focus();
  }, [focus]);

  return (
    <div className="space-y-4 p-5">
      <div className="flex gap-3">
        <OutcomeIcon aria-hidden className={cn("mt-0.5 size-7 shrink-0", tone)} />
        <div className="min-w-0 space-y-1">
          <h2
            id="decision-title"
            ref={headingRef}
            tabIndex={-1}
            className="font-serif text-2xl leading-tight font-semibold outline-none"
          >
            {t(`outcome.${outcome}.title`)}
          </h2>
          <p className="text-sm">{t(`outcome.${outcome}.body`)}</p>
        </div>
      </div>
      {last ? (
        <p className="border-t border-border pt-3 text-sm text-muted-foreground">
          {t("lastDecision", { name: personName(last.reviewer), date: formatDay(locale, last.created_at) })}
          {last.feedback ? <span className="mt-1 block break-words text-foreground">{last.feedback}</span> : null}
        </p>
      ) : null}
      <div className="space-y-2">
        {next ? (
          <Button
            asChild
            className={cn(archivalPrimaryButton, "h-auto min-h-11 w-full justify-between gap-3 px-4 py-2.5 whitespace-normal")}
          >
            <Link href={next.href}>
              <span className="min-w-0 text-left">
                <span className="block">{t("next")}</span>
                <span className="line-clamp-2 font-sans text-sm font-normal tracking-normal break-words normal-case">
                  {next.name}
                </span>
              </span>
              <IconArrowRight aria-hidden className="size-4 shrink-0" />
            </Link>
          </Button>
        ) : (
          <p className="text-sm">{t("noNext")}</p>
        )}
        <Button asChild variant="outline" className={cn(archivalSecondaryButton, "h-11 w-full")}>
          <Link href={backHref}>{t("back")}</Link>
        </Button>
        {onChange ? (
          <Button type="button" variant="ghost" className="h-11 w-full" onClick={onChange}>
            {t("change")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

interface DecisionFormProps {
  record: ReviewRecord;
  token?: string;
  allowed: Verdict[];
  onCancel?: () => void;
  onDecided: () => void;
  /** Someone else settled the record first. */
  onStale: () => void;
}

interface FormErrors {
  verdict?: string;
  conflict?: string;
  feedback?: string;
  submit?: string;
}

function DecisionForm({ record, token, allowed, onCancel, onDecided, onStale }: DecisionFormProps) {
  const t = useTranslations("reviewWorkspace.decision");
  const tw = useTranslations("reviewWorkspace");
  const label = useCodeLabel();
  const { reviewerRole, isStaff } = useUserRoles();
  const uid = useId();
  const formRef = useRef<HTMLFormElement>(null);

  const [verdict, setVerdict] = useState<Verdict | "">("");
  const [conflict, setConflict] = useState("");
  const [reconciliation, setReconciliation] = useState("");
  const [feedback, setFeedback] = useState("");
  const [reasonCode, setReasonCode] = useState("");
  const [confidence, setConfidence] = useState("");
  const [method, setMethod] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);

  // The API refuses an override from a community reviewer, so it is not offered.
  const canOverride = isStaff || !reviewerRole || reviewerRole.can_override_confidence;
  const settles = isAccept(verdict) || verdict === "reject";
  const needsConflict = settles && record.flags.some((f) => f.flag_type === "contradiction");
  const needsFeedback = verdict === "reject" || verdict === "request_changes";
  const withdrawing = record.status === "accepted";
  const own = Boolean(record.viewer_is_author);
  const note = useStandingNote({ ...record, viewer_verdict: null });
  const verdictTitle = (v: Verdict) =>
    v === "reject" && withdrawing ? t("withdraw.title") : label("verdicts", v);

  const review = (e: React.FormEvent) => {
    e.preventDefault();
    const found: FormErrors = {};
    if (!verdict) found.verdict = t("errors.verdict");
    if (needsConflict && !conflict) found.conflict = t("errors.conflict");
    if (needsFeedback && !feedback.trim()) {
      found.feedback = verdict === "reject" ? t("errors.feedbackReject") : t("errors.feedbackChanges");
    }
    setErrors(found);
    const first = found.verdict ? "verdict" : found.conflict ? "conflict" : found.feedback ? "feedback" : null;
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`[data-field="${first}"]:not(:disabled)`)?.focus();
      return;
    }
    setConfirming(true);
  };

  const submit = async () => {
    if (!verdict || !token) return;
    setPending(true);
    try {
      await apiFetchJson(`${legacyDataApiPath("review-workspace", record.entity_id, "decide")}/`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          verdict,
          conflict_handling: needsConflict ? conflict : "not_applicable",
          reconciliation_note: needsConflict ? reconciliation : "",
          feedback,
          internal_note: internalNote,
          ...(needsFeedback && reasonCode ? { reason_code: reasonCode } : {}),
          ...(confidence ? { confidence_override: confidence } : {}),
          ...(isAccept(verdict) && method ? { verification_method: method } : {}),
        }),
      });
      setConfirming(false);
      onDecided();
    } catch (err) {
      setConfirming(false);
      setErrors({ submit: getApiErrorMessage(err, t("errors.submit")) });
      if (err instanceof ApiError && err.status === 409) onStale();
    } finally {
      setPending(false);
    }
  };

  return (
    <form ref={formRef} noValidate onSubmit={review} className="field-scope space-y-5 p-5">
      <ConfirmActionDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("confirmTitle")}
        description={
          verdict ? (
            <>
              <p className="font-medium break-words text-foreground">{record.name || tw("untitled")}</p>
              <p className="mt-1">
                {verdictTitle(verdict)}. {t(withdrawing ? "withdraw.hint" : `hints.${verdict}`)}
              </p>
            </>
          ) : undefined
        }
        confirmLabel={t("confirm")}
        cancelLabel={t("cancel")}
        confirmVariant={verdict === "reject" ? "destructive" : "default"}
        onConfirm={submit}
        isPending={pending}
      />

      <div>
        <h2 id="decision-title" className="font-serif text-2xl font-semibold">
          {t("title")}
        </h2>
        {note ? <p className="mt-1 text-sm">{note}</p> : null}
      </div>

      <fieldset aria-describedby={errors.verdict ? `${uid}-verdict-error` : undefined}>
        <legend className="sr-only">{t("verdict")}</legend>
        <div className="divide-y divide-border border border-border">
          {VERDICTS.filter((v) => allowed.includes(v.value) || (own && PENDING.includes(record.status))).map(
            ({ value, icon: VerdictIcon, tone }) => {
              const off = !allowed.includes(value);
              const chosen = verdict === value;
              return (
                <label
                  key={value}
                  className={cn(
                    "flex min-h-11 items-start gap-3 px-3 py-2.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-ring",
                    off ? "cursor-not-allowed text-muted-foreground" : "cursor-pointer",
                    chosen ? "bg-secondary" : !off && "hover:bg-accent",
                  )}
                >
                  <input
                    type="radio"
                    name={`${uid}-verdict`}
                    data-field="verdict"
                    aria-labelledby={`${uid}-${value}`}
                    aria-describedby={`${uid}-${value}-hint`}
                    value={value}
                    checked={chosen}
                    disabled={off}
                    onChange={() => {
                      setVerdict(value);
                      setErrors({});
                    }}
                    className="mt-1 size-4 shrink-0 outline-none"
                  />
                  <span className="min-w-0 flex-1">
                    <span id={`${uid}-${value}`} className="block text-sm leading-6 font-medium">{verdictTitle(value)}</span>
                    <span id={`${uid}-${value}-hint`} className={cn("block text-sm", !off && "text-muted-foreground")}>
                      {t(withdrawing ? "withdraw.hint" : `hints.${value}`)}
                    </span>
                  </span>
                  <VerdictIcon aria-hidden className={cn("mt-0.5 size-5 shrink-0", !off && tone)} />
                </label>
              );
            },
          )}
        </div>
        <FieldError id={`${uid}-verdict-error`}>{errors.verdict}</FieldError>
      </fieldset>

      {isAccept(verdict) && record.has_source === false ? (
        <p className="flex gap-2 text-sm text-warning">
          <IconAlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          {t("acceptWithoutSource")}
        </p>
      ) : null}

      {needsConflict ? (
        <div className="space-y-2">
          <Label htmlFor={`${uid}-conflict`}>
            <IconScale aria-hidden className="size-4 text-warning" />
            {t("conflict.label")}
          </Label>
          <Select
            value={conflict}
            onValueChange={(v) => {
              setConflict(v);
              setErrors((prev) => ({ ...prev, conflict: undefined }));
            }}
          >
            <SelectTrigger
              id={`${uid}-conflict`}
              data-field="conflict"
              aria-invalid={Boolean(errors.conflict)}
              aria-describedby={errors.conflict ? `${uid}-conflict-error` : undefined}
              className="w-full data-[size=default]:h-11"
            >
              <SelectValue placeholder={t("conflict.placeholder")} />
            </SelectTrigger>
            <SelectContent>
              {CONFLICT_OPTIONS.map((o) => (
                <SelectItem key={o} value={o}>
                  {t(`conflict.${o}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldError id={`${uid}-conflict-error`}>{errors.conflict}</FieldError>
          {conflict ? (
            <>
              <Label htmlFor={`${uid}-reconciliation`}>{t("conflict.note")}</Label>
              <Textarea
                id={`${uid}-reconciliation`}
                value={reconciliation}
                onChange={(e) => setReconciliation(e.target.value)}
                rows={2}
              />
            </>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-2">
        <Label htmlFor={`${uid}-feedback`}>{needsFeedback ? t("feedback.required") : t("feedback.optional")}</Label>
        <Textarea
          id={`${uid}-feedback`}
          data-field="feedback"
          value={feedback}
          onChange={(e) => {
            setFeedback(e.target.value);
            setErrors((prev) => ({ ...prev, feedback: undefined }));
          }}
          aria-required={needsFeedback}
          aria-invalid={Boolean(errors.feedback)}
          aria-describedby={`${uid}-feedback-${errors.feedback ? "error" : "hint"}`}
          rows={3}
        />
        {errors.feedback ? (
          <FieldError id={`${uid}-feedback-error`}>{errors.feedback}</FieldError>
        ) : (
          <p id={`${uid}-feedback-hint`} className="text-sm text-muted-foreground">
            {t("feedback.hint")}
          </p>
        )}
      </div>

      {needsFeedback ? <ReasonCodeSelect value={reasonCode} onChange={setReasonCode} /> : null}

      <details className="border-y border-border xl:border-b-0">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring">
          {t("more")}
        </summary>
        <div className="space-y-4 pt-1 pb-4">
          {canOverride ? (
            <OptionSelect
              label={t("confidence.label")}
              unset={t("confidence.keep")}
              value={confidence}
              onChange={setConfidence}
              options={CONFIDENCE_OPTIONS.map((o) => [o, label("tiers", o)])}
            />
          ) : null}
          {isAccept(verdict) ? (
            <OptionSelect
              label={t("method.label")}
              unset={t("method.unset")}
              value={method}
              onChange={setMethod}
              options={METHOD_OPTIONS.map((o) => [o, t(`method.${o}`)])}
            />
          ) : null}
          <div className="space-y-2">
            <Label htmlFor={`${uid}-internal`}>{t("internalNote")}</Label>
            <Textarea
              id={`${uid}-internal`}
              value={internalNote}
              onChange={(e) => setInternalNote(e.target.value)}
              rows={2}
            />
          </div>
        </div>
      </details>

      {/* Stays in sight when the panel is taller than the window. */}
      <div className="space-y-2 bg-card xl:sticky xl:bottom-0 xl:-mx-5 xl:-mb-5 xl:border-t xl:border-border xl:p-5">
        {errors.submit ? (
          <p role="alert" className="flex gap-2 border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <IconAlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
            {errors.submit}
          </p>
        ) : null}
        <Button type="submit" disabled={pending} className={cn(archivalPrimaryButton, "h-11 w-full gap-2")}>
          {pending ? <IconLoader2 aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : null}
          {t("submit")}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" className="h-11 w-full" onClick={onCancel}>
            {t("keep")}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

function FieldError({ id, children }: { id: string; children?: string }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="mt-2 flex gap-2 text-sm text-destructive">
      <IconAlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
      {children}
    </p>
  );
}

interface OptionSelectProps {
  label: string;
  /** Text of the "no choice" entry. */
  unset: string;
  value: string;
  onChange: (value: string) => void;
  options: [value: string, label: string][];
}

function OptionSelect({ label, unset, value, onChange, options }: OptionSelectProps) {
  const id = useId();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {/* Radix reserves the empty string, so "no choice" needs a value of its own. */}
      <Select value={value || "none"} onValueChange={(v) => onChange(v === "none" ? "" : v)}>
        <SelectTrigger id={id} className="w-full data-[size=default]:h-11">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">{unset}</SelectItem>
          {options.map(([key, text]) => (
            <SelectItem key={key} value={key}>
              <span className="first-letter:uppercase">{text}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
