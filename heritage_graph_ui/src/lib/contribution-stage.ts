/**
 * Presentation of a contributor-facing stage. The stage itself comes from the
 * backend (`contribution_stage.py`); this file only maps it to an icon, a tone
 * and the steps of the progress timeline. An unrecognised stage is shown as
 * "unknown", never as pending.
 */

import type { HgIconName } from "@/components/hg-icon";
import type {
  ContributionKind,
  ContributionStage,
} from "@/lib/types/contribution";

const STAGES: readonly ContributionStage[] = [
  "draft",
  "in_review",
  "needs_you",
  "processing",
  "published",
  "not_accepted",
  "superseded",
  "withdrawn",
  "unknown",
];

export function asStage(value: unknown): ContributionStage {
  return STAGES.includes(value as ContributionStage)
    ? (value as ContributionStage)
    : "unknown";
}

export type StageTone = "neutral" | "pending" | "action" | "success" | "danger";

interface StageMeta {
  icon: HgIconName;
  tone: StageTone;
}

const STAGE_META: Record<ContributionStage, StageMeta> = {
  draft: { icon: "manuscript", tone: "neutral" },
  in_review: { icon: "history", tone: "pending" },
  needs_you: { icon: "contribute", tone: "action" },
  processing: { icon: "settings", tone: "pending" },
  published: { icon: "heritage-site", tone: "success" },
  not_accepted: { icon: "filter", tone: "danger" },
  superseded: { icon: "custody-transfer", tone: "neutral" },
  withdrawn: { icon: "download", tone: "neutral" },
  unknown: { icon: "help", tone: "neutral" },
};

export function stageMeta(stage: ContributionStage): StageMeta {
  return STAGE_META[asStage(stage)];
}

/**
 * Tailwind token classes for a tone (tokens live in globals.css). Teal frames
 * work that is moving on its own; the warning pair marks the one stage where
 * the contributor must act.
 */
export const TONE_CLASS: Record<StageTone, string> = {
  neutral: "border-border bg-muted text-muted-foreground",
  pending: "border-secondary-foreground/15 bg-secondary text-secondary-foreground",
  action: "border-warning bg-warning-soft text-warning-on-soft",
  success: "border-success/30 bg-success/10 text-success",
  danger: "border-destructive/30 bg-destructive/10 text-destructive",
};

export const KIND_ICON: Record<ContributionKind, HgIconName> = {
  entity: "heritage-site",
  relationship: "graph",
  dataset: "datasets",
  photo: "artifact",
};

export type StepKey = "received" | "review" | "published";
export type StepState = "done" | "current" | "action" | "stopped" | "upcoming";

export interface ProgressStep {
  key: StepKey;
  state: StepState;
}

/**
 * The three steps shown on the progress timeline. Returns an empty list when
 * the stage says nothing reliable about progress (unknown), so the UI shows no
 * timeline rather than a guessed one.
 */
export function progressSteps(stage: ContributionStage): ProgressStep[] {
  const steps = (
    received: StepState,
    review: StepState,
    published: StepState,
  ): ProgressStep[] => [
    { key: "received", state: received },
    { key: "review", state: review },
    { key: "published", state: published },
  ];
  switch (asStage(stage)) {
    case "draft":
      return steps("current", "upcoming", "upcoming");
    case "in_review":
    case "processing":
      return steps("done", "current", "upcoming");
    case "needs_you":
      return steps("done", "action", "upcoming");
    case "published":
    case "superseded":
      return steps("done", "done", "done");
    case "not_accepted":
    case "withdrawn":
      return steps("done", "stopped", "upcoming");
    default:
      return [];
  }
}

/** Stages whose next move is the contributor's. */
export function needsAttention(stage: ContributionStage): boolean {
  return stage === "needs_you";
}

const KNOWN_EVENTS = [
  "submitted",
  "accepted",
  "approved",
  "rejected",
  "changes_requested",
  "revised",
  "commented",
  "escalated",
  "flagged",
  "conflict_resolved",
  "withdrawn",
  "validation_failed",
  "pending_review",
  "imported",
  "import_failed",
] as const;

/** The `myContributions.events.*` key for a backend timeline event. */
export function eventKey(event: string): string {
  return (KNOWN_EVENTS as readonly string[]).includes(event) ? event : "other";
}

/** A short date in the reader's locale; the raw value if it cannot be parsed. */
export function formatDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
