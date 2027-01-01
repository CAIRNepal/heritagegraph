/** Shapes returned by the review endpoints, and the plain logic that reads them. */

import type { OntologyClass } from "@/lib/ontology";
import { isSystemKey } from "@/lib/knowledge/record-proposal";

/** Matches `LONG_WAIT_DAYS` in the backend's `review_queue.py`. */
export const LONG_WAIT_DAYS = 14;

/** `accept_with_edits` is retired: only decisions made before 2027 carry it. */
export type Verdict = "accept" | "accept_with_edits" | "request_changes" | "reject" | "escalate";
export type ReviewState = "new" | "waiting_on_contributor" | "resubmitted" | "revised";

export interface Person {
  id?: number | string;
  username?: string;
  first_name?: string;
  last_name?: string;
  contributor_score?: number;
}

export interface TriageBreakdown {
  age_norm: number;
  flags_norm: number;
  conflict_boost: number;
  source_penalty: number;
  weights: Record<string, number>;
  days_in_review: number;
  unresolved_flag_count: number;
  has_contradiction: boolean;
  worst_source_type: string | null;
  /** Place in the trust order of source kinds, 1 being the most trusted. */
  source_tier?: number | null;
  source_tier_count?: number;
}

/** Where a record stands, sent with queue rows and with the full record. */
export interface ReviewStanding {
  status?: string;
  review_state?: ReviewState | null;
  state_since?: string | null;
  has_source?: boolean;
  awaiting_second_review?: boolean;
  viewer_is_author?: boolean;
  viewer_verdict?: Verdict | null;
}

export interface QueueRow extends ReviewStanding {
  entity_id: string;
  name: string;
  category?: string;
  record_type?: string | null;
  created_at?: string;
  contributor?: Person | null;
  days_in_review?: number;
  flag_count?: number;
  has_conflicts?: boolean;
  is_fork?: boolean;
}

export interface Revision {
  revision_id: string;
  revision_number: number;
  data: Record<string, unknown>;
  created_by: Person;
  created_at: string;
}

export interface ReviewDecision {
  id: string;
  reviewer: Person;
  verdict: Verdict;
  feedback: string;
  internal_note: string;
  reconciliation_note: string;
  created_at: string;
}

export interface ReviewFlag {
  id: string;
  flag_type: string;
  flagged_by: Person;
  reason: string;
  created_at: string;
}

export interface Proposal {
  links: {
    slot: string;
    label: string;
    target_id: string;
    target_type: string;
    target_label: string | null;
    target_status: string | null;
  }[];
  values: { slot: string; label: string; value: unknown }[];
  source: { id: string; name: string; kind: string } | null;
  source_citation: string;
  source_kind: string;
  confidence: string;
}

export interface ParentComment {
  id: number;
  comment: string;
  user: Person | string;
  created_at: string;
  replies?: ParentComment[];
}

export interface ForkContext {
  fork_id: string;
  parent_entity_id: string;
  parent_entity_name: string;
  fork_reason_tag_display: string;
  fork_status: string;
  reason: string;
  diff_summary: Record<string, unknown> | null;
  diff_field_count: number;
  forked_from_revision_number: number | null;
  parent_comments?: ParentComment[];
  created_at: string;
}

export interface ReviewRecord extends ReviewStanding {
  entity_id: string;
  name: string;
  description: string;
  category: string;
  record_type?: string | null;
  status: string;
  dual_review?: { required: boolean; reasons: string[]; needed: number; approvals: string[]; approvals_count?: number };
  proposal?: Proposal;
  contributor: Person;
  current_revision: Revision | null;
  created_at: string;
  updated_at: string;
  revisions: Revision[];
  activities: {
    activity_id: string;
    user: Person;
    activity_type: string;
    comment: string | null;
    created_at: string;
  }[];
  review_decisions: ReviewDecision[];
  flags: ReviewFlag[];
  contributor_stats: {
    total_contributions: number;
    accepted_contributions: number;
    acceptance_rate: number;
  };
  is_fork?: boolean;
  fork_context?: ForkContext | null;
  triage_priority?: number;
  triage_breakdown?: TriageBreakdown;
}

export interface QueuePosition {
  count: number;
  position: number | null;
  previous: { entity_id: string; name: string } | null;
  next: { entity_id: string; name: string } | null;
  next_open: { entity_id: string; name: string } | null;
}

export function personName(person?: Person | string | null): string {
  if (!person) return "";
  if (typeof person === "string") return person;
  return [person.first_name, person.last_name].filter(Boolean).join(" ") || person.username || "";
}

/** The text acceptance publishes: the current revision, not simply the newest one. */
export function revisionUnderReview(record: ReviewRecord): Revision | null {
  return record.current_revision ?? record.revisions[0] ?? null;
}

export function previousRevision(record: ReviewRecord): Revision | null {
  const current = revisionUnderReview(record);
  if (!current) return null;
  return record.revisions.reduce<Revision | null>(
    (best, r) =>
      r.revision_number < current.revision_number &&
      (!best || r.revision_number > best.revision_number)
        ? r
        : best,
    null,
  );
}

export type RankReasonKey = "conflict" | "flags" | "wait" | "noSource" | "sourceUnknown" | "sourceTier";

export interface RankReason {
  key: RankReasonKey;
  points: number;
  count?: number;
  tier?: string;
}

/** What put a record where it is in the queue, biggest share first. */
export function rankReasons(breakdown: TriageBreakdown, hasSource = true): RankReason[] {
  const w = breakdown.weights;
  const points = (weight: number | undefined, share: number) => Math.round((weight ?? 0) * share * 1000);
  const source: RankReason = {
    key: breakdown.worst_source_type ? "sourceTier" : hasSource ? "sourceUnknown" : "noSource",
    points: points(w.w_source, breakdown.source_penalty),
    tier: breakdown.worst_source_type ?? undefined,
  };
  const reasons: RankReason[] = [
    { key: "conflict", points: points(w.w_conflict, breakdown.conflict_boost) },
    {
      key: "flags",
      points: points(w.w_flags, breakdown.flags_norm),
      count: breakdown.unresolved_flag_count,
    },
    { key: "wait", points: points(w.w_age, breakdown.age_norm), count: breakdown.days_in_review },
    source,
  ];
  return reasons.filter((r) => r.points > 0).sort((a, b) => b.points - a.points);
}

export interface Claim {
  key: string;
  label: string;
  value: string;
  /** Provenance recorded for this field alone. */
  source?: string;
  /** What the previous revision said, when this one changes it. */
  was?: string;
  changed: boolean;
}

/** Shown in their own section, or bookkeeping the contributor never wrote. */
const ELSEWHERE = new Set(["source_citation", "field_sources", "media", "access_tier"]);

function isBlank(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === "object" && Object.keys(value as object).length === 0;
}

function humanKey(key: string): string {
  const words = key.replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Any stored value as readable text; never raw JSON. */
export function readableValue(value: unknown): string {
  if (isBlank(value)) return "";
  if (Array.isArray(value)) return value.map(readableValue).filter(Boolean).join(", ");
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => !isBlank(v))
      .map(([k, v]) => `${humanKey(k)}: ${readableValue(v)}`)
      .join("; ");
  }
  return String(value);
}

export function buildClaims(
  data: Record<string, unknown>,
  previous: Record<string, unknown> | null,
  cls?: Pick<OntologyClass, "fields"> | null,
): { claims: Claim[]; emptyCount: number } {
  const fields = new Map((cls?.fields ?? []).map((f) => [f.key, f]));
  const sources = (data.field_sources ?? {}) as Record<string, unknown>;
  const text = (key: string, value: unknown) =>
    fields.get(key)?.options?.find((o) => o.value === value)?.label ?? readableValue(value);

  const claims: Claim[] = [];
  let emptyCount = 0;
  for (const key of Object.keys(data)) {
    if (isSystemKey(key) || ELSEWHERE.has(key)) continue;
    const value = text(key, data[key]);
    const before = previous && key in previous ? text(key, previous[key]) : "";
    const changed = previous !== null && before !== value;
    if (!value && !before) {
      emptyCount += 1;
      continue;
    }
    // The name is the page heading; repeat it only when it is being changed.
    if (key === "name" && !changed) continue;
    claims.push({
      key,
      label: fields.get(key)?.label ?? humanKey(key),
      value,
      source: readableValue(sources[key]) || undefined,
      was: changed && before ? before : undefined,
      changed,
    });
  }
  return { claims, emptyCount };
}
