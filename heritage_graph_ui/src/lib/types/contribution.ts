/**
 * Shapes returned by `GET /api/v1/data/my-work/` (see
 * `heritage_graph/apps/heritage_data/my_work.py`). The backend owns `stage`;
 * the UI never derives it from a raw status.
 */

export type ContributionKind = "entity" | "relationship" | "dataset" | "photo";

export type ContributionStage =
  | "draft"
  | "in_review"
  | "needs_you"
  | "processing"
  | "published"
  | "not_accepted"
  | "superseded"
  | "withdrawn"
  | "unknown";

export interface ContributionFeedback {
  /** The kind of event that carried the note, e.g. `changes_requested`. */
  kind: string;
  /** The full note, never truncated. */
  text: string;
  at: string;
}

export interface ContributionLinks {
  /** The tracker page for this contribution. */
  detail: string;
  /** The live public page once published. */
  live: string | null;
  /** Where the contributor can act on a note, when they can. */
  revise: string | null;
}

export interface MyWorkItem {
  kind: ContributionKind;
  id: string;
  /** Short reference the contributor can quote, e.g. `3f9a12bc`. */
  ref: string;
  title: string;
  /** Relationship proposals read as a sentence; other kinds are null. */
  sentence: string | null;
  category: string | null;
  stage: ContributionStage;
  raw_status: string | null;
  submitted_at: string;
  updated_at: string;
  latest_feedback: ContributionFeedback | null;
  links: ContributionLinks;
}

export interface TimelineEvent {
  /** Backend event name, e.g. `submitted`, `changes_requested`, `imported`. */
  event: string;
  at: string;
  /** Username, or null when the system acted. */
  actor: string | null;
  note: string;
}

export interface MyWorkDetail extends MyWorkItem {
  timeline: TimelineEvent[];
}

export interface TypicalWait {
  days: number;
  sample: number;
}

export interface MyWorkPage {
  /** Rows matching the stage filter and the search. */
  count: number;
  /** Rows per stage for the same search, whatever the stage filter is. */
  stage_counts: Partial<Record<ContributionStage, number>>;
  results: MyWorkItem[];
  /** Null when there is too little data. */
  typical_wait?: TypicalWait | null;
}
