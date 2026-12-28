/**
 * One sentence about a record, composed only from its published facts and
 * accepted relations. A part the data does not hold is left out, and a claim
 * held with less than certainty is said with "probably" or "possibly".
 */

import { translate, type InterfaceLocale } from "@/i18n/translate";
import type { Confidence, HeritageCategory, HeritageRecord, RecordRelation } from "@/lib/heritage-record";

/** Type words with their own translation; other records are named by category. */
const TYPE_NOUNS = new Set([
  "temple",
  "stupa",
  "chaitya",
  "pati",
  "sattal",
  "dharmashala",
  "dhungedhara",
  "pokhari",
  "kumarihouse",
  "buddhistmonument",
]);

/** How many names a clause gives before counting the rest. */
const NAMED = 2;

type Hedge = "" | "probably" | "possibly";

const HEDGES: Record<Confidence, Hedge> = {
  certain: "",
  likely: "probably",
  uncertain: "possibly",
  speculative: "possibly",
};

const RANK: Record<Hedge, number> = { "": 0, probably: 1, possibly: 2 };

interface Clause {
  key: string;
  names: string[];
  count: number;
}

export function leadSentence(record: HeritageRecord, locale: InterfaceLocale): string | null {
  const t = (key: string, values?: Record<string, string | number>) =>
    translate(locale, `record.lead.${key}`, values);
  const summary = record.summary.toLocaleLowerCase("en");
  const unsaid = (name: string) => !summary.includes(name.toLocaleLowerCase("en"));

  const held = (predicate: string, direction: "in" | "out" = "out") =>
    record.relations.filter((r) => r.predicate === predicate && r.direction === direction);
  const hedgeOf = (relations: RecordRelation[]): string => {
    const worst = relations
      .map((r) => (r.evidence?.confidence ? HEDGES[r.evidence.confidence] : ""))
      .reduce<Hedge>((a, b) => (RANK[b] > RANK[a] ? b : a), "");
    return worst ? `${t(`hedge.${worst}`)} ` : "";
  };

  const named = (key: string, predicate: string, direction: "in" | "out" = "out") => {
    const relations = held(predicate, direction).filter((r) => unsaid(r.target.name));
    const names = [...new Set(relations.map((r) => r.target.name))];
    if (!names.length) return undefined;
    const list =
      names.length === 1
        ? names[0]
        : names.length === NAMED
          ? t("list.two", { a: names[0], b: names[1] })
          : t("list.more", { a: names[0], b: names[1], count: names.length - NAMED });
    return t(key, { names: list, hedge: hedgeOf(relations) });
  };

  /** A count of what points here; a summary is taken to have said it already. */
  const counted = (key: string, predicate: string) => {
    if (summary) return undefined;
    const relations = held(predicate, "in");
    const totals = record.relationGroups?.filter((g) => g.predicate === predicate && g.direction === "in") ?? [];
    const count = totals.length ? totals.reduce((n, g) => n + g.total, 0) : relations.length;
    return count ? t(key, { count, hedge: hedgeOf(relations) }) : undefined;
  };

  // Where: a festival is held somewhere, a place lies inside another, the rest stand somewhere.
  const placing =
    record.category === "places"
      ? held("located_in")
      : [...held("has_current_location"), ...held("took_place_at")];
  const placeName = record.category === "places" ? placing[0]?.target.name : record.location || placing[0]?.target.name;
  const place =
    placeName && placeName !== record.name && unsaid(placeName)
      ? t("place", { place: placeName, hedge: hedgeOf(placing.filter((r) => r.target.name === placeName)) })
      : undefined;

  const byCategory: Partial<Record<HeritageCategory, () => (string | undefined)[]>> = {
    monuments: () => [named("dedicatedTo", "dedicated_to") ?? named("tradition", "has_religious_tradition")],
    festivals: () => [named("honouring", "invokes_deity") ?? named("tradition", "has_religious_tradition")],
    deities: () => [named("tradition", "has_religious_tradition"), counted("dedications", "dedicated_to")],
    persons: () => [named("commissioned", "commissioned_by", "in")],
    places: () => [counted("sites", "has_current_location")],
    traditions: () => [counted("linked", "has_religious_tradition")],
  };
  const clauses = (byCategory[record.category]?.() ?? [named("tradition", "has_religious_tradition")]).filter(
    (c): c is string => Boolean(c),
  );
  // Beside a summary, only a relation the summary leaves out is worth a sentence.
  if (!clauses.length && (!place || summary)) return null;

  const word = record.type.toLowerCase().replace(/[^a-z]/g, "");
  const noun = TYPE_NOUNS.has(word) ? t(`type.${word}`) : t(`category.${record.category}`);
  const sentence = t("sentence", {
    subject: t("subject", { noun, article: /^[aeiou]/i.test(noun) ? "an" : "a" }),
    place: place ?? "",
    relation: clauses.join(""),
  })
    .replace(/\s+/g, " ")
    .replace(/[\s,]+\./, ".")
    .trim();
  return sentence.charAt(0).toLocaleUpperCase(locale) + sentence.slice(1);
}
