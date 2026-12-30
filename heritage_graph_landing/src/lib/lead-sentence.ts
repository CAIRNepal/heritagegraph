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


type Hedge = "" | "probably" | "possibly";

/** Claims ranked from the strongest; one with no stated confidence counts as certain. */
const RANKS: Record<Confidence, number> = { certain: 0, likely: 1, uncertain: 2, speculative: 2 };
const HEDGE_BY_RANK: Hedge[] = ["", "probably", "possibly"];

const rankOf = (r: RecordRelation) => (r.evidence?.confidence ? RANKS[r.evidence.confidence] : 0);

/** The name the importer gives a place it has none for. */
const isPlaceholder = (name: string) => name.trim().toLowerCase() === "unnamed place";

export function leadSentence(record: HeritageRecord, locale: InterfaceLocale): string | null {
  const t = (key: string, values?: Record<string, string | number>) =>
    translate(locale, `record.lead.${key}`, values);
  const summary = record.summary.toLocaleLowerCase("en");
  const unsaid = (name: string) => !summary.includes(name.toLocaleLowerCase("en"));

  const held = (predicate: string, direction: "in" | "out" = "out") =>
    record.relations.filter(
      (r) => r.predicate === predicate && r.direction === direction && !isPlaceholder(r.target.name),
    );
  const worded = (hedge: Hedge) => (hedge ? `${t(`hedge.${hedge}`)} ` : "");
  const hedgeOfStrongest = (relations: RecordRelation[]) =>
    worded(HEDGE_BY_RANK[relations.length ? Math.min(...relations.map(rankOf)) : 0]);
  /** The strongest claims' targets, the most particular first: up to three named. */
  const named = (key: string, relations: RecordRelation[]) => {
    const unstated = relations.filter((r) => unsaid(r.target.name));
    if (!unstated.length) return undefined;
    const strongest = Math.min(...unstated.map(rankOf));
    const top = unstated
      .filter((r) => rankOf(r) === strongest)
      .sort((a, b) =>
        // A deity is told apart by the rarest; traditions read from the most widely held.
        a.predicate === "has_religious_tradition"
          ? (b.targetLinked ?? 0) - (a.targetLinked ?? 0) || a.target.name.localeCompare(b.target.name, "en")
          : (a.targetLinked ?? Infinity) - (b.targetLinked ?? Infinity),
      );
    const [a, b, c, ...rest] = [...new Set(top.map((r) => r.target.name))];
    const list = rest.length
      ? t("list.more", { a, b, c, count: rest.length })
      : c
        ? t("list.three", { a, b, c })
        : b
          ? t("list.two", { a, b })
          : a;
    return t(key, { names: list, hedge: worded(HEDGE_BY_RANK[strongest]) });
  };

  const incoming = (predicate: string) => {
    const relations = held(predicate, "in");
    const groups = record.relationGroups?.filter((g) => g.predicate === predicate && g.direction === "in") ?? [];
    const monumentRelations = relations.filter((r) => r.target.category === "monuments");
    const total = groups.length ? groups.reduce((n, g) => n + g.total, 0) : relations.length;
    // A backend that does not count monuments is believed only as far as the page can see.
    const monuments = groups.length ? groups.reduce((n, g) => n + (g.monuments ?? 0), 0) : monumentRelations.length;
    /**
     * A count is hedged by the weakest claim among the records it counts. The
     * backend says which that is; without it, the links the page holds do.
     */
    const hedge = (counted: "monuments" | "records") => {
      const stated = groups.map((g) => (counted === "monuments" ? g.monumentConfidence : g.confidence));
      const ranks = stated.every((c) => c !== undefined) && stated.length
        ? stated.map((c) => (c ? RANKS[c] : 0))
        : (counted === "monuments" ? monumentRelations : relations).map(rankOf);
      return worded(HEDGE_BY_RANK[Math.max(0, ...ranks)]);
    };
    return { relations, total, monuments, hedge };
  };

  /**
   * A count of what points here; a summary is taken to have said it already.
   * `key` speaks of monuments, so without any it gives way to `${key}Records`.
   */
  const counted = (key: string, predicate: string) => {
    if (summary) return undefined;
    const { total, monuments, hedge } = incoming(predicate);
    if (!total) return undefined;
    return monuments
      ? t(key, { count: monuments, hedge: hedge("monuments") })
      : t(`${key}Records`, { count: total, hedge: hedge("records") });
  };

  const commissioned = () => {
    const monuments = held("commissioned_by", "in").filter((r) => r.target.category === "monuments");
    if (monuments.length) return named("commissioned", monuments);
    const { total, hedge } = incoming("commissioned_by");
    return total && !summary ? t("commissionedRecords", { count: total, hedge: hedge("records") }) : undefined;
  };

  // Where: a festival is held somewhere, a place lies inside another, the rest stand somewhere.
  const placing =
    record.category === "places"
      ? held("located_in")
      : [...held("has_current_location"), ...held("took_place_at")];
  const placeName = record.category === "places" ? placing[0]?.target.name : record.location || placing[0]?.target.name;
  const place =
    placeName && placeName !== record.name && !isPlaceholder(placeName) && unsaid(placeName)
      ? t("place", { place: placeName, hedge: hedgeOfStrongest(placing.filter((r) => r.target.name === placeName)) })
      : undefined;

  const out = (key: string, predicate: string) => named(key, held(predicate));
  const tradition = () => out("tradition", "has_religious_tradition");
  const byCategory: Partial<Record<HeritageCategory, () => (string | undefined)[]>> = {
    monuments: () => [out("dedicatedTo", "dedicated_to") ?? tradition()],
    festivals: () => [out("honouring", "invokes_deity") ?? tradition()],
    deities: () => [tradition(), counted("dedications", "dedicated_to")],
    persons: () => [commissioned()],
    places: () => [counted("sites", "has_current_location")],
    traditions: () => [
      summary || !incoming("has_religious_tradition").total
        ? undefined
        : t("linked", {
            count: incoming("has_religious_tradition").total,
            hedge: incoming("has_religious_tradition").hedge("records"),
          }),
    ],
  };
  const clauses = (byCategory[record.category]?.() ?? [tradition()]).filter(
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
