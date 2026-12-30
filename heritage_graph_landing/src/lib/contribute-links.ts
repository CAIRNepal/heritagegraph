import { APP_URL } from "@/lib/config";

/**
 * Deep links from a public record to the exact place in the curator app where
 * that record can be improved: its edit form, scrolled to the field the visitor
 * asked about (`?intent=`, read by the app's lib/contribute-intent.ts), or a new
 * connection with this record already filled in as the subject.
 */
export type ContributeIntent =
  | "edit"
  | "photo"
  | "nepali"
  | "date"
  | "history"
  | "place"
  | "sources"
  | "report"
  | "connect";

/** Catalog kind (hg-<kind>-<pk>) to the relationship form's subject type. */
const SUBJECT_TYPE: Readonly<Record<string, string>> = {
  structure: "architecturalstructure",
  monument: "monument",
  festival: "festival",
  deity: "deity",
  person: "person",
  guthi: "guthi",
  ritual: "ritualevent",
  location: "location",
  tradition: "tradition",
  event: "event",
  // The relationship form cannot take an iconographic object as its subject yet.
  iconography: "",
  // Nor an object, a manuscript or a document.
  object: "",
  manuscript: "",
  document: "",
};

const REF_RE = /^hg-([a-z]+)-([0-9]{1,12})$/;

/** The record's kind and primary key, or null when the ref is missing or not a known kind. */
export function parseRecordRef(ref: string | undefined): { kind: string; pk: string } | null {
  const m = ref ? REF_RE.exec(ref) : null;
  if (!m || !(m[1] in SUBJECT_TYPE)) return null;
  return { kind: m[1], pk: m[2] };
}

/** Where to contribute `intent` for this record; the general contribute page when the record has no usable ref. */
export function contributeHref(ref: string | undefined, intent: ContributeIntent): string {
  const parsed = parseRecordRef(ref);
  if (!parsed) return `${APP_URL}/contribute`;
  if (intent === "connect") {
    if (!SUBJECT_TYPE[parsed.kind]) return `${APP_URL}/contribute`;
    const qs = new URLSearchParams({ subjectType: SUBJECT_TYPE[parsed.kind], subjectId: parsed.pk });
    return `${APP_URL}/contribute/relationship-proposal?${qs.toString()}`;
  }
  const qs = new URLSearchParams({ id: parsed.pk, intent });
  return `${APP_URL}/contribute/${parsed.kind}?${qs.toString()}`;
}

/** The "What this record holds" rows (record-insights `holdings`) to the intent each one invites. */
export const HOLDING_INTENT: Readonly<Record<string, ContributeIntent>> = {
  photo: "photo",
  place: "place",
  date: "date",
  nepali: "nepali",
  history: "history",
  links: "connect",
  sources: "sources",
};
