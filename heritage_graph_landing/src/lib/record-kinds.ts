/**
 * The three kinds of catalogued item: objects, manuscripts and documents. Unlike a temple or a
 * festival, each is read as a catalogue entry: who keeps it, under what number, what it is made
 * of, and where its holder describes it.
 *
 * Everything this site assumes about how the backend states those fields is here. The catalog's
 * `facts` are `{label, value}` pairs; a fact is recognised by its label, and one that is not
 * recognised is still shown, under its own label.
 */

import type { HeritageCategory, LabelledValue } from "@/lib/heritage-record";

export const ITEM_CATEGORIES: ReadonlySet<HeritageCategory> = new Set<HeritageCategory>([
  "objects",
  "manuscripts",
  "documents",
]);

export type ItemKey =
  | "type"
  | "date"
  | "dateText"
  | "script"
  | "language"
  | "material"
  | "technique"
  | "extent"
  | "dimensions"
  | "subject"
  | "author"
  | "completeness"
  | "publisher"
  | "identifierScheme"
  | "identifier"
  | "keeper"
  | "reference"
  | "location"
  | "access"
  | "recordUrl"
  | "other";

/** Fact labels, lower case, by what they state. */
const LABELS: Record<string, ItemKey> = {
  "type": "type",
  "object type": "type",
  "document type": "type",
  "date": "date",
  "created": "date",
  "published": "date",
  "publication date": "date",
  "date as stated": "dateText",
  "date as written": "dateText",
  "date text": "dateText",
  "script": "script",
  "language": "language",
  "material": "material",
  "materials": "material",
  "technique": "technique",
  "extent": "extent",
  "folios": "extent",
  "dimensions": "dimensions",
  "subject": "subject",
  "subject area": "subject",
  "author": "author",
  "authors": "author",
  "completeness": "completeness",
  "publisher": "publisher",
  "identifier scheme": "identifierScheme",
  "identifier": "identifier",
  "keeper": "keeper",
  "kept by": "keeper",
  "accession number": "reference",
  "reel number": "reference",
  "location": "location",
  "access": "access",
  "access note": "access",
  "record": "recordUrl",
  "record url": "recordUrl",
  "record page": "recordUrl",
};

export interface ItemFact extends LabelledValue {
  key: ItemKey;
}

export interface ItemEntry {
  /** The normalised date, "" when the source's words could not be read as one. */
  date: string;
  /** The date as the source words it, "" when not given. */
  dateText: string;
  keeper: string;
  /** Accession number, reel number or identifier. */
  reference: string;
  /** The holder's own page for this item; only ever an http(s) address. */
  recordUrl?: string;
  /** What the record states, in the order a reader of that kind looks for it. */
  facts: ItemFact[];
}

/** Which facts come first; the rest keep their order after these. */
const ORDER: Partial<Record<HeritageCategory, ItemKey[]>> = {
  manuscripts: [
    "date", "dateText", "script", "language", "material", "extent", "dimensions",
    "subject", "author", "completeness", "keeper", "reference",
  ],
  objects: [
    "type", "date", "dateText", "material", "technique", "dimensions", "location", "keeper", "reference",
  ],
  documents: ["type", "author", "date", "dateText", "publisher", "language", "identifier", "access"],
};

export function webAddress(value: string | null | undefined): string | undefined {
  const v = (value ?? "").trim();
  return /^https?:\/\/[^\s]+$/i.test(v) ? v : undefined;
}

export interface ItemSource {
  facts: LabelledValue[];
  /** Taken when the payload states them outside `facts`. */
  record_url?: string;
  date_text?: string;
  external_ids?: Record<string, string>;
}

export function itemEntry(category: HeritageCategory, api: ItemSource): ItemEntry {
  const facts: ItemFact[] = api.facts
    .filter((f) => f.value?.trim())
    .map((f) => ({ label: f.label, value: f.value.trim(), key: LABELS[f.label.trim().toLowerCase()] ?? "other" }));
  const value = (key: ItemKey) => facts.find((f) => f.key === key)?.value ?? "";

  const recordUrl =
    webAddress(api.record_url) ?? webAddress(api.external_ids?.record_url) ?? webAddress(value("recordUrl"));
  const stated = api.date_text?.trim() ?? "";
  if (stated && !value("dateText")) facts.push({ key: "dateText", label: "Date as stated", value: stated });

  // "DOI" and "10.1000/x" are one fact to a reader.
  const scheme = value("identifierScheme");
  let shown = facts.filter((f) => f.key !== "recordUrl" && f.key !== "identifierScheme");
  if (scheme) {
    shown = shown.map((f) => (f.key === "identifier" ? { ...f, value: `${scheme} ${f.value}` } : f));
  }
  // A manuscript's accession number is the number of the reel it was filmed on.
  if (category === "manuscripts") {
    shown = shown.map((f) => (f.key === "reference" ? { ...f, label: "Reel number" } : f));
  }
  const date = value("date");
  const dateText = value("dateText");
  // Said once when the normalised date adds nothing to the source's words.
  if (date && dateText === date) shown = shown.filter((f) => f.key !== "dateText");

  const order = ORDER[category] ?? [];
  const rank = (key: ItemKey) => (order.includes(key) ? order.indexOf(key) : order.length);
  shown.sort((a, b) => rank(a.key) - rank(b.key));

  return {
    date,
    dateText,
    keeper: value("keeper"),
    reference: shown.find((f) => f.key === "reference")?.value ?? shown.find((f) => f.key === "identifier")?.value ?? "",
    recordUrl,
    facts: shown,
  };
}
