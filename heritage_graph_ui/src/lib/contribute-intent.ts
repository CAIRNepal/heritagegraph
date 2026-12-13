import type { HgIconName } from "@/components/hg-icon";

/**
 * Why a visitor opened a record's edit form, passed as `?intent=` by the public
 * record page ("Add a date", "Add a source", "Report an issue", ...). The form
 * scrolls to the field that intent is about and says what to add there.
 *
 * Photographs, the Nepali name and issue reports have no form field of their
 * own yet, so they land on the description (`note`) with an explanation.
 */
export const CONTRIBUTE_INTENTS = [
  "edit",
  "photo",
  "nepali",
  "date",
  "history",
  "place",
  "sources",
  "report",
] as const;

export type ContributeIntent = (typeof CONTRIBUTE_INTENTS)[number];

/** Field keys to try, in order; the first one the form shows is the target. */
const INTENT_FIELDS: Record<ContributeIntent, readonly string[]> = {
  edit: [],
  photo: ["note"],
  nepali: ["note"],
  date: [
    "construction_date",
    "was_produced_by_event",
    "birth_timespan",
    "lunar_date_tithi",
    "recurrence_pattern",
    "last_known_existence_date",
  ],
  history: ["note"],
  place: ["place_coordinates", "has_current_location", "took_place_at", "start_place"],
  sources: ["documented_in_source", "was_documented_by"],
  report: ["note"],
};

export const INTENT_ICON: Record<ContributeIntent, HgIconName> = {
  edit: "contribute",
  photo: "upload",
  nepali: "language",
  date: "calendar",
  history: "history",
  place: "place",
  sources: "provenance",
  report: "help",
};

export function parseContributeIntent(raw: string | null | undefined): ContributeIntent | null {
  const v = raw?.trim();
  return v && (CONTRIBUTE_INTENTS as readonly string[]).includes(v) ? (v as ContributeIntent) : null;
}

/**
 * The field an intent points at, among the keys the form actually renders.
 * Falls back to the description for anything specific, and to no field
 * (top of the form) for a general edit.
 */
export function intentFieldKey(intent: ContributeIntent, shownKeys: readonly string[]): string | null {
  if (intent === "edit") return null;
  const shown = new Set(shownKeys);
  const hit = INTENT_FIELDS[intent].find((k) => shown.has(k));
  if (hit) return hit;
  return shown.has("note") ? "note" : null;
}
