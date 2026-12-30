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
import { languageName } from "@/lib/language-name";

export const ITEM_CATEGORIES: ReadonlySet<HeritageCategory> = new Set<HeritageCategory>([
  "objects",
  "manuscripts",
  "documents",
]);

export type ItemKey =
  | "aka"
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
  "also known as": "aka",
  "type": "type",
  // For objects and manuscripts "Date" is the source's words and "Years" the normalised date;
  // a document has only its "Date".
  "date": "date",
  "years": "date",
  "script": "script",
  "language": "language",
  "material": "material",
  "technique": "technique",
  "folios": "extent",
  "dimensions": "dimensions",
  "size": "dimensions",
  "subject": "subject",
  "author of the text": "author",
  "authors": "author",
  "state": "completeness",
  "publisher": "publisher",
  "identifier scheme": "identifierScheme",
  "identifier": "identifier",
  "kept by": "keeper",
  "accession number": "reference",
  "reel number": "reference",
  "place": "location",
  "licence or limits of the document": "access",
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
    "aka", "date", "dateText", "script", "language", "material", "extent", "dimensions",
    "subject", "author", "completeness", "keeper", "reference",
  ],
  objects: [
    "aka", "type", "date", "dateText", "material", "technique", "dimensions", "keeper", "reference", "location",
  ],
  documents: ["aka", "type", "author", "date", "dateText", "publisher", "language", "identifier", "access"],
};

/** A year with unknown digits in words: "17XX" is the 1700s, "171X" the 1710s. */
function readable(date: string): string {
  return date.replace(/\b(\d{2})XX\b/g, "$100s").replace(/\b(\d{3})X\b/g, "$10s");
}

export function webAddress(value: string | null | undefined): string | undefined {
  const v = (value ?? "").trim();
  return /^https?:\/\/[^\s]+$/i.test(v) ? v : undefined;
}

const plain = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * An item's notes without the lines that only repeat a fact ("Material, as catalogued: palm-leaf"
 * beside the fact "Palm leaf"). A note that says more than the fact is kept.
 */
export function itemNotes(text: string, facts: LabelledValue[]): string {
  const stated = new Set(facts.map((f) => plain(f.value)));
  return text
    .split(/\n{2,}/)
    .filter((block) => {
      const said = /^[^:\n]{3,60}: ([^\n]+)$/.exec(block.trim());
      return !said || !stated.has(plain(said[1]));
    })
    .join("\n\n");
}

/** A note line that states one field: "Duties: Festivals and worship". */
const FIELD_LINE = /^(\p{Lu}[^:.\n]{2,80}): (.+)$/u;

/** Said on the record itself; on a card it repeats down the whole list and tells the records apart no better. */
const BOOK_LICENCE = /\s*The licence stated is that of the book[^.…]*[.…]?/g;

/**
 * A guthi's notes state its duties, community and standing as "Field: value" lines. They are
 * read as facts; what is left is its prose.
 */
export function guthiNotes(paragraphs: string[]): { prose: string[]; facts: LabelledValue[] } {
  const stated = new Map<string, string[]>();
  const prose = paragraphs
    .map((paragraph) =>
      paragraph
        .split(/\n+/)
        .filter((line) => {
          const field = FIELD_LINE.exec(line.trim());
          if (!field) return true;
          const values = stated.get(field[1]) ?? [];
          if (!values.includes(field[2])) stated.set(field[1], [...values, field[2]]);
          return false;
        })
        .join("\n")
        .trim(),
    )
    .filter(Boolean);
  return { prose, facts: [...stated].map(([label, values]) => ({ label, value: values.join("; ") })) };
}

/**
 * A card's preview of an item or guthi. Their notes are often "Field: value" lines,
 * which run together in two clamped lines, so only the prose among them is shown.
 */
export function cardSummary(category: HeritageCategory, text: string): string {
  if (category !== "guthis" && !ITEM_CATEGORIES.has(category)) return text;
  return text
    .split(/\n+/)
    .filter((line) => !FIELD_LINE.test(line.trim()))
    .join(" ")
    .replace(BOOK_LICENCE, "")
    .trim();
}

export function itemEntry(category: HeritageCategory, api: { facts: LabelledValue[] }): ItemEntry {
  const facts: ItemFact[] = api.facts
    .filter((f) => f.value?.trim())
    .map((f) => {
      const label = f.label.trim();
      const key = LABELS[label.toLowerCase()] ?? "other";
      const value = f.value.trim();
      if (label.toLowerCase() === "date" && category !== "documents") {
        return { key: "dateText" as const, label: "Date as stated", value };
      }
      if (label.toLowerCase() === "years") return { key, label: "Date", value: readable(value) };
      // Several languages arrive as one value, "Sanskrit; mr".
      if (key === "language") return { key, label, value: value.split("; ").map(languageName).join("; ") };
      return { key, label, value };
    });
  const value = (key: ItemKey) => facts.find((f) => f.key === key)?.value ?? "";
  const recordUrl = webAddress(value("recordUrl"));

  // "DOI" and "10.1000/x" are one fact to a reader.
  const scheme = value("identifierScheme");
  let shown = facts.filter((f) => f.key !== "recordUrl" && f.key !== "identifierScheme");
  // A scheme that is a phrase ("Number printed in the source") follows the identifier instead.
  const phrase = scheme.includes(" ");
  if (scheme) {
    const worded = (id: string) => (phrase ? `${id} (${scheme.toLowerCase()})` : `${scheme} ${id}`);
    shown = shown.map((f) => (f.key === "identifier" ? { ...f, value: worded(f.value) } : f));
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
    reference:
      value("reference") || (phrase ? value("identifier") : (shown.find((f) => f.key === "identifier")?.value ?? "")),
    recordUrl,
    facts: shown,
  };
}
