/** State and decision logic for the contributor aids, kept free of React. */
import { distanceKm } from "@/lib/heritage-atlas/atlas-model";

/** The kinds of the public catalogue (`public_catalog.KINDS`). */
export const AID_KINDS = [
  "structure", "monument", "festival", "ritual", "person", "guthi", "deity",
  "location", "tradition", "iconography", "event", "object", "manuscript", "document",
] as const;
export type AidKind = (typeof AID_KINDS)[number];

export type GapWhat = "date" | "place" | "description";

/** The column each kind keeps a date or a place in; absent means it has none. */
const GAP_FIELD: Record<GapWhat, Partial<Record<AidKind, string>>> = {
  date: {
    structure: "construction_date", monument: "construction_date", festival: "date", ritual: "date", person: "birth_date",
    iconography: "creation_date", event: "start_date", object: "creation_date", manuscript: "creation_date",
    document: "publication_date",
  },
  place: {
    structure: "location_name", monument: "location_name", festival: "location_name", ritual: "location_name",
    guthi: "location", location: "point", iconography: "location_name", object: "location_name",
  },
  description: Object.fromEntries(AID_KINDS.map((k) => [k, "description"])),
};

export function gapField(what: GapWhat, kind: AidKind): string | null {
  return GAP_FIELD[what][kind] ?? null;
}

const INTENT: Record<GapWhat, string> = { date: "date", place: "place", description: "history" };

export interface RecordAccess {
  kind: string;
  pk: number;
  name: string;
  can_edit: boolean;
  entity_id: string | null;
}

/**
 * Where a contributor can act on a published record. Only the person who added
 * a record (and curators) may edit it; others suggest a change through its
 * review entry, and where there is none the record can only be read.
 */
export function recordAction(
  access: RecordAccess,
  what?: GapWhat,
): { mode: "edit" | "suggest" | "view"; href: string } {
  if (access.can_edit) {
    const intent = what ? INTENT[what] : "edit";
    return { mode: "edit", href: `/contribute/${access.kind}?id=${access.pk}&intent=${intent}` };
  }
  if (access.entity_id) return { mode: "suggest", href: `/knowledge/entity/view/${access.entity_id}` };
  return { mode: "view", href: `/knowledge/${access.kind}/view/${access.pk}` };
}

export interface Point {
  lat: number;
  lng: number;
}

/** About 11 km: all the server needs to pick the candidates. */
export function coarsePosition({ lat, lng }: Point): Point {
  return { lat: Math.round(lat * 10) / 10, lng: Math.round(lng * 10) / 10 };
}

/** Closest first, measured on the phone from its exact position. */
export function byDistance<T extends Point>(here: Point, places: T[], limit = 30): (T & { km: number })[] {
  return places
    .map((p) => ({ ...p, km: distanceKm({ lat: here.lat, lon: here.lng }, { lat: p.lat, lon: p.lng }) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, limit);
}

export interface SheetField {
  key: string;
  label: string;
  type: string;
  required?: boolean;
  help?: string;
}

const ASKABLE = new Set(["text", "textarea", "select", "multiselect", "date", "edtf_date", "number", "boolean"]);
const NOT_A_QUESTION = /(^id$|^status$|_id$|contributor|access_tier|confidence|coordinates|^point$|url|identifier|media|wikidata|iiif)/;

/**
 * The form fields worth asking a person about. With a record, the ones it does
 * not yet answer come first.
 */
export function sheetQuestions<F extends SheetField>(
  fields: F[],
  record: Record<string, unknown> | null,
  limit = 14,
): { field: F; missing: boolean }[] {
  const blank = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
  const rows = fields
    .filter((f) => ASKABLE.has(f.type) && !NOT_A_QUESTION.test(f.key))
    .map((field) => ({ field, missing: record !== null && blank(record[field.key]) }));
  return [...rows.filter((r) => r.missing), ...rows.filter((r) => !r.missing)].slice(0, limit);
}

export interface BookCitation {
  title: string;
  author: string;
  year: string;
  page: string;
}

/** One plain citation line: "Author (Year). Title, p. 45." Blank parts are left out. */
export function composeBookCitation({ title, author, year, page }: BookCitation): string {
  const t = title.trim().replace(/\.+$/, "");
  if (!t) return "";
  const a = author.trim().replace(/\.+$/, "");
  const y = year.trim();
  const p = page.trim().replace(/^(pp?\.|pages?)\s*/i, "").replace(/\.+$/, "");
  const head = a ? `${a}${y ? ` (${y})` : ""}. ` : "";
  const body = [t, !a && y ? y : "", p ? `${/[-–,]/.test(p) ? "pp." : "p."} ${p}` : ""].filter(Boolean).join(", ");
  return `${head}${body}.`;
}
