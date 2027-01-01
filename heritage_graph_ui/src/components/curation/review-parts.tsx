"use client";

import {
  IconAlertTriangle,
  IconArrowsSplit,
  IconChecks,
  IconClock,
  IconFileOff,
  IconFlag,
  IconHourglass,
  IconRefreshDot,
  IconUser,
  IconUserCheck,
  type Icon,
} from "@tabler/icons-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { useOntology } from "@/lib/ontology";
import { TONE_CLASS, formatDay, type StageTone } from "@/lib/contribution-stage";
import { cidocRecordFromRevision } from "@/lib/knowledge/cultural-entity-view-href";
import { archivalTextLink } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

import {
  LONG_WAIT_DAYS,
  buildClaims,
  personName,
  previousRevision,
  rankReasons,
  readableValue,
  revisionUnderReview,
  type Claim,
  type ReviewRecord,
  type ReviewStanding,
} from "./review-data";

/** A label for a stored code; an unknown code is shown in plain words, not hidden. */
export function useCodeLabel() {
  const t = useTranslations("reviewWorkspace");
  return (group: "verdicts" | "flagTypes" | "statuses" | "activities" | "tiers", code: string) => {
    const key = `${group}.${code}`;
    return t.has(key as Parameters<typeof t.has>[0])
      ? t(key as Parameters<typeof t>[0])
      : code.replace(/_/g, " ");
  };
}

export function Signal({ icon: SignalIcon, tone, children }: { icon: Icon; tone: StageTone; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex min-h-6 items-center gap-1.5 border px-2 py-0.5 text-xs font-medium",
        TONE_CLASS[tone],
      )}
    >
      <SignalIcon aria-hidden className="size-3.5 shrink-0" />
      {children}
    </span>
  );
}

interface RecordSignalsProps extends ReviewStanding {
  flagCount: number;
  hasConflicts: boolean;
  isFork?: boolean;
  className?: string;
}

/** Everything that changes what a reviewer does with a record, most decisive first. */
export function RecordSignals({ flagCount, hasConflicts, isFork, className, ...standing }: RecordSignalsProps) {
  const t = useTranslations("reviewWorkspace");
  const { review_state: state, viewer_verdict: verdict } = standing;
  const signals: React.ReactNode[] = [];
  const add = (key: string, icon: Icon, tone: StageTone, text: string) =>
    signals.push(
      <Signal key={key} icon={icon} tone={tone}>
        {text}
      </Signal>,
    );

  if (standing.viewer_is_author) add("own", IconUser, "neutral", t("standing.own"));
  if (verdict) add("verdict", IconUserCheck, "neutral", t(`standing.${verdict}`));
  if (standing.awaiting_second_review) add("second", IconChecks, "pending", t("standing.second"));
  if (state === "waiting_on_contributor") add("state", IconHourglass, "neutral", t("states.waiting_on_contributor"));
  if (state === "resubmitted" || state === "revised") add("state", IconRefreshDot, "pending", t(`states.${state}`));
  if (hasConflicts) add("conflict", IconAlertTriangle, "danger", t("conflict"));
  // A contradiction is itself a flag; count only the others beside it.
  const others = flagCount - (hasConflicts ? 1 : 0);
  if (others > 0) add("flags", IconFlag, "action", t(hasConflicts ? "moreFlags" : "flags", { count: others }));
  if (standing.has_source === false) add("source", IconFileOff, "action", t("noSource"));
  if (isFork) add("fork", IconArrowsSplit, "neutral", t("fork"));

  return signals.length ? <p className={cn("flex flex-wrap gap-1.5", className)}>{signals}</p> : null;
}

export function Wait({ days, className }: { days: number; className?: string }) {
  const t = useTranslations("reviewWorkspace");
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-sm tabular-nums",
        days >= LONG_WAIT_DAYS ? "font-medium text-warning" : "text-muted-foreground",
        className,
      )}
    >
      <IconClock aria-hidden className="size-4" />
      {t("waiting", { days })}
    </span>
  );
}

interface SectionProps {
  title: string;
  icon: Icon;
  aside?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function Section({ title, icon: SectionIcon, aside, children, className }: SectionProps) {
  return (
    <section className={cn("px-5 py-5", className)}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="flex items-center gap-2 font-serif text-xl leading-tight font-semibold">
          <SectionIcon aria-hidden className="size-4.5 shrink-0 text-secondary-foreground" />
          {title}
        </h3>
        {aside ? <div className="text-sm text-muted-foreground">{aside}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function FlagList({ record }: { record: ReviewRecord }) {
  const locale = useLocale();
  const t = useTranslations("reviewWorkspace");
  const label = useCodeLabel();
  return (
    <ul className="space-y-2">
      {record.flags.map((flag) => {
        const conflict = flag.flag_type === "contradiction";
        const FlagIcon = conflict ? IconAlertTriangle : IconFlag;
        return (
          <li key={flag.id} className={cn("flex gap-3 border p-3 text-sm", TONE_CLASS[conflict ? "danger" : "action"])}>
            <FlagIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0">
              <p className="font-medium">{label("flagTypes", flag.flag_type)}</p>
              <p className="break-words text-foreground">{flag.reason || t("record.noFlagReason")}</p>
              <p className="mt-0.5 text-xs text-foreground">
                {t("record.byOn", { name: personName(flag.flagged_by), date: formatDay(locale, flag.created_at) })}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function RankReasons({ record }: { record: ReviewRecord }) {
  const t = useTranslations("reviewWorkspace");
  const label = useCodeLabel();
  if (!record.triage_breakdown) return null;
  const reasons = rankReasons(record.triage_breakdown, record.has_source);
  if (!reasons.length) return <p className="text-sm text-muted-foreground">{t("rank.none")}</p>;
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{t("rank.caption")}</caption>
      <thead className="sr-only">
        <tr>
          <th scope="col">{t("rank.reason")}</th>
          <th scope="col">{t("rank.points")}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {reasons.map((r, i) => (
          <tr key={r.key}>
            <th scope="row" className={cn("py-1.5 pr-4 text-left", i === 0 ? "font-medium" : "font-normal")}>
              {t(`rank.${r.key}`, {
                count: r.count ?? 0,
                tier: r.tier ? label("tiers", r.tier) : "",
              })}
            </th>
            <td className="py-1.5 text-right text-muted-foreground tabular-nums">
              {t("rank.value", { points: r.points })}
            </td>
          </tr>
        ))}
        <tr>
          <th scope="row" className="py-1.5 pr-4 text-left font-medium">
            {t("rank.total")}
          </th>
          <td className="py-1.5 text-right font-medium tabular-nums">
            {t("rank.value", { points: record.triage_priority ?? 0 })}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function Evidence({ record }: { record: ReviewRecord }) {
  const t = useTranslations("reviewWorkspace");
  const label = useCodeLabel();
  const proposal = record.proposal;
  const tier = record.triage_breakdown?.source_tier;
  const citation = proposal?.source?.name || proposal?.source_citation;
  const kind = proposal?.source?.kind || proposal?.source_kind;

  if (!citation) {
    return record.has_source ? (
      <p className="text-sm">{t("record.sourceOnRecord")}</p>
    ) : (
      <div className={cn("flex gap-3 border p-3 text-sm", TONE_CLASS.action)}>
        <IconFileOff aria-hidden className="mt-0.5 size-4 shrink-0" />
        <div>
          <p className="font-medium">{t("noSource")}</p>
          <p>{t("record.noSourceBody")}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <p className="max-w-[65ch] text-base break-words">{citation}</p>
      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
        <Fact label={t("record.sourceKind")}>{kind || t("record.notStated")}</Fact>
        <Fact label={t("record.sourceStrength")}>
          {tier
            ? t("record.tier", { tier, count: record.triage_breakdown?.source_tier_count ?? tier })
            : t("record.strengthUnknown")}
        </Fact>
        <Fact label={t("record.confidence")}>
          {proposal?.confidence ? label("tiers", proposal.confidence) : t("record.notStated")}
        </Fact>
      </dl>
    </div>
  );
}

export function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words first-letter:uppercase">{children}</dd>
    </div>
  );
}

function ClaimRow({ claim }: { claim: Claim }) {
  const t = useTranslations("reviewWorkspace");
  return (
    <div className="grid gap-x-4 gap-y-0.5 py-2.5 sm:grid-cols-[minmax(7rem,1fr)_minmax(0,3fr)]">
      <dt className="text-sm text-muted-foreground">{claim.label}</dt>
      <dd className="min-w-0 text-[0.9375rem] break-words whitespace-pre-line">
        {claim.value || <span className="text-muted-foreground">{t("record.removed")}</span>}
        {claim.changed ? (
          <span className="mt-0.5 block text-sm text-muted-foreground">
            {claim.was ? t("record.was", { value: claim.was }) : t("record.added")}
          </span>
        ) : null}
        {claim.source ? (
          <span className="mt-0.5 block text-sm text-muted-foreground">
            {t("record.fieldSource", { source: claim.source })}
          </span>
        ) : null}
      </dd>
    </div>
  );
}

export function useClaims(record: ReviewRecord) {
  const { getOntologyClass } = useOntology();
  return useMemo(() => {
    const revision = revisionUnderReview(record);
    const domain = cidocRecordFromRevision(revision)?.domain;
    return buildClaims(
      revision?.data ?? {},
      previousRevision(record)?.data ?? null,
      domain ? getOntologyClass(domain) : null,
    );
  }, [record, getOntologyClass]);
}

/** What the record would say once published, as label, value and source. */
export function Claims({ record, limit }: { record: ReviewRecord; limit?: number }) {
  const t = useTranslations("reviewWorkspace");
  const { claims, emptyCount } = useClaims(record);
  const links = record.proposal?.links ?? [];
  const values = record.proposal?.values ?? [];
  const shown = limit ? claims.slice(0, limit) : claims;
  const hidden = claims.length - shown.length;

  if (!claims.length && !links.length && !values.length) {
    return <p className="text-sm text-muted-foreground">{t("record.noClaims")}</p>;
  }
  return (
    <>
      <dl className="-my-2.5 divide-y divide-border">
        {shown.map((claim) => (
          <ClaimRow key={claim.key} claim={claim} />
        ))}
        {values.map((v) => (
          <ClaimRow
            key={`value-${v.slot}`}
            claim={{ key: v.slot, label: v.label, value: readableValue(v.value), changed: false }}
          />
        ))}
        {links.map((l) => (
          <div
            key={`${l.slot}-${l.target_id}`}
            className="grid gap-x-4 gap-y-0.5 py-2.5 sm:grid-cols-[minmax(7rem,1fr)_minmax(0,3fr)]"
          >
            <dt className="text-sm text-muted-foreground">{l.label}</dt>
            <dd className="min-w-0 text-[0.9375rem] break-words">
              {l.target_label ?? t("record.missingTarget", { id: l.target_id })}
              <span className="text-sm text-muted-foreground"> ({l.target_type})</span>
              {l.target_label && l.target_status && l.target_status !== "accepted" ? (
                <span className="block text-sm text-warning">{t("record.linkPending")}</span>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
      {hidden > 0 || emptyCount > 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          {[
            hidden > 0 ? t("record.moreClaims", { count: hidden }) : null,
            emptyCount > 0 ? t("record.emptyFields", { count: emptyCount }) : null,
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      ) : null}
    </>
  );
}

export function ContributorFacts({ record }: { record: ReviewRecord }) {
  const t = useTranslations("reviewWorkspace");
  const { contributor, contributor_stats: stats } = record;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-base font-medium break-words">
        {personName(contributor)}
        {personName(contributor) !== contributor.username ? (
          <span className="font-normal text-muted-foreground"> {`@${contributor.username}`}</span>
        ) : null}
      </p>
      <dl className="flex flex-wrap gap-x-8 gap-y-2 tabular-nums">
        <Fact label={t("record.contributions")}>{stats.total_contributions}</Fact>
        <Fact label={t("record.accepted")}>
          {t("record.acceptedOf", { count: stats.accepted_contributions, rate: stats.acceptance_rate })}
        </Fact>
        {typeof contributor.contributor_score === "number" ? (
          <Fact label={t("record.scoreLabel")}>{contributor.contributor_score}</Fact>
        ) : null}
      </dl>
    </div>
  );
}

export function DecisionHistory({ record }: { record: ReviewRecord }) {
  const locale = useLocale();
  const t = useTranslations("reviewWorkspace");
  const label = useCodeLabel();
  if (!record.review_decisions.length) {
    return <p className="text-sm text-muted-foreground">{t("record.noDecisions")}</p>;
  }
  return (
    <ol className="space-y-3">
      {record.review_decisions.map((d) => (
        <li key={d.id} className="text-sm">
          <p>
            <span className="font-medium">{label("verdicts", d.verdict)}</span>{" "}
            <span className="text-muted-foreground">
              {t("record.byOn", { name: personName(d.reviewer), date: formatDay(locale, d.created_at) })}
            </span>
          </p>
          {d.feedback ? <p className="max-w-[65ch] break-words">{d.feedback}</p> : null}
          {d.reconciliation_note ? (
            <p className="max-w-[65ch] break-words text-muted-foreground">
              {t("record.conflictNote", { note: d.reconciliation_note })}
            </p>
          ) : null}
          {d.internal_note ? (
            <p className="max-w-[65ch] break-words text-muted-foreground">
              {t("record.internalNoteShown", { note: d.internal_note })}
            </p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

/** Why this reviewer should not, or cannot yet, decide the record. */
export function useStandingNote(s: ReviewStanding | null | undefined): string | null {
  const t = useTranslations("reviewWorkspace");
  const locale = useLocale();
  if (!s) return null;
  const since = s.state_since ? formatDay(locale, s.state_since) : "";
  if (s.viewer_is_author) return t("notes.own");
  if (s.viewer_verdict === "accept" || s.viewer_verdict === "accept_with_edits") return t("notes.approved");
  if (s.viewer_verdict === "escalate") return t("notes.escalated");
  if (s.review_state === "waiting_on_contributor") return t("notes.waiting", { date: since });
  return null;
}

export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className={cn(archivalTextLink, "inline-flex min-h-6 items-center gap-1")}>
      {children}
    </Link>
  );
}
