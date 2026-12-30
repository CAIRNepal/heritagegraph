import { describe, expect, it } from "vitest";

import type { Confidence, HeritageRecord, RecordRelation, RelationGroup } from "@/lib/heritage-record";
import { makeRecord } from "@/test/fixtures";

import { leadSentence } from "./lead-sentence";

const rel = (
  predicate: string,
  name: string,
  over: { direction?: "in" | "out"; confidence?: Confidence; category?: "deities" | "places" | "monuments" } = {},
): RecordRelation => ({
  predicate,
  label: predicate,
  direction: over.direction ?? "out",
  target: { name, classLabel: "Test", category: over.category },
  evidence: over.confidence ? { confidence: over.confidence, citation: "" } : undefined,
});

/** A record holding only what a test gives it. */
const record = (over: Partial<HeritageRecord> = {}): HeritageRecord => ({
  ...makeRecord(),
  name: "Test Temple",
  category: "monuments",
  type: "Temple",
  location: "",
  origin: "",
  summary: "",
  relations: [],
  relationGroups: undefined,
  ...over,
});

const both = (r: HeritageRecord) => [leadSentence(r, "en"), leadSentence(r, "tr")];

describe("the lead sentence", () => {
  it("states the type, the place and the deity, in both languages", () => {
    const r = record({
      location: "Test Town",
      relations: [rel("dedicated_to", "Test Deity", { confidence: "certain" })],
    });
    expect(both(r)).toEqual([
      "A temple in Test Town, dedicated to Test Deity.",
      "Test Town konumunda Test Deity adına adanmış bir tapınak.",
    ]);
  });

  it("hedges what is not certain, by the claims it names", () => {
    const r = record({ relations: [rel("dedicated_to", "Test Deity", { confidence: "likely" })] });
    expect(both(r)).toEqual([
      "A temple, probably dedicated to Test Deity.",
      "Muhtemelen Test Deity adına adanmış bir tapınak.",
    ]);
    const weak = record({
      relations: [
        rel("dedicated_to", "Test One", { confidence: "likely" }),
        rel("dedicated_to", "Test Two", { confidence: "speculative" }),
      ],
    });
    // Only the strongest claims are named, so a weak one hedges nothing else.
    expect(leadSentence(weak, "en")).toBe("A temple, probably dedicated to Test One.");
  });

  it("is grammatical with parts missing, and says nothing when there is only a type", () => {
    expect(both(record({ location: "Test Town" }))).toEqual([
      "A temple in Test Town.",
      "Test Town konumunda bir tapınak.",
    ]);
    expect(both(record())).toEqual([null, null]);
  });

  it("names three and counts from four", () => {
    const of = (...names: string[]) =>
      record({ type: "Architectural structure", relations: names.map((n) => rel("dedicated_to", `Test ${n}`)) });
    expect(leadSentence(of("One", "Two", "Three"), "en")).toBe(
      "A monument, dedicated to Test One, Test Two and Test Three.",
    );
    expect(leadSentence(of("One", "Two", "Three", "Four"), "en")).toBe(
      "A monument, dedicated to Test One, Test Two, Test Three and 1 other.",
    );
    expect(leadSentence(of("One", "Two", "Three"), "tr")).toBe("Test One, Test Two ve Test Three adına adanmış bir anıt.");
  });

  it("orders by confidence, then by the fewest linked records", () => {
    const at = (name: string, linked: number, confidence: Confidence) => ({
      ...rel("dedicated_to", name, { confidence }),
      targetLinked: linked,
    });
    const temple = record({
      relations: [at("Test Broad", 90, "certain"), at("Test Doubted", 1, "likely"), at("Test Narrow", 3, "certain")],
    });
    expect(leadSentence(temple, "en")).toBe("A temple, dedicated to Test Narrow and Test Broad.");
  });

  it("skips the importer's placeholder place", () => {
    expect(leadSentence(record({ location: "Unnamed place" }), "en")).toBeNull();
  });

  it("speaks of temples, sites and commissions only for monuments", () => {
    const group = (predicate: string, total: number, monuments: number) => ({
      predicate,
      direction: "in" as const,
      label: predicate,
      total,
      monuments,
    });
    const deity = (monuments: number) =>
      record({ category: "deities", type: "Deity", relationGroups: [group("dedicated_to", 3, monuments)] });
    expect(leadSentence(deity(2), "en")).toBe("A deity with 2 monuments dedicated to them.");
    expect(leadSentence(deity(0), "en")).toBe("A deity with 3 records dedicated to them.");
    const place = record({
      category: "places",
      type: "Location",
      relationGroups: [group("has_current_location", 4, 0)],
    });
    expect(leadSentence(place, "en")).toBe("A place, with 4 records.");
    const person = record({
      category: "persons",
      type: "Person",
      relations: [rel("commissioned_by", "Test Festival", { direction: "in" })],
    });
    expect(leadSentence(person, "en")).toBe("A person who commissioned 1 record.");
  });

  it("speaks of a festival by where it is held and whom it honours", () => {
    const r = record({
      category: "festivals",
      type: "Festival",
      relations: [
        rel("took_place_at", "Test Town", { category: "places" }),
        rel("invokes_deity", "Test Deity"),
      ],
    });
    expect(both(r)).toEqual([
      "A festival in Test Town, honouring Test Deity.",
      "Test Town konumunda Test Deity onuruna düzenlenen bir festival.",
    ]);
  });

  it("counts what points at a deity, a place and a tradition from the group totals", () => {
    const group = (predicate: string, total: number) => ({
      predicate,
      direction: "in" as const,
      label: predicate,
      total,
      monuments: total,
    });
    const deity = record({ category: "deities", type: "Deity", relationGroups: [group("dedicated_to", 3)] });
    expect(leadSentence(deity, "en")).toBe("A deity with 3 monuments dedicated to them.");
    const place = record({
      category: "places",
      type: "Location",
      relations: [rel("located_in", "Test District", { category: "places" })],
      relationGroups: [group("has_current_location", 2000)],
    });
    expect(leadSentence(place, "en")).toBe("A place in Test District, with 2,000 recorded sites.");
    const tradition = record({ category: "traditions", type: "Tradition", relationGroups: [group("has_religious_tradition", 1)] });
    expect(leadSentence(tradition, "en")).toBe("A tradition with 1 record linked to it.");
    expect(leadSentence(tradition, "tr")).toBe("1 kayıtla ilişkili bir gelenek.");
  });

  it("speaks of a person by what they commissioned", () => {
    const r = record({
      category: "persons",
      type: "Person",
      relations: [rel("commissioned_by", "Test Temple Two", { direction: "in", category: "monuments" })],
    });
    expect(both(r)).toEqual([
      "A person who commissioned Test Temple Two.",
      "Test Temple Two yapılarını yaptıran bir kişi.",
    ]);
  });

  it("adds to a summary only what the summary does not already say", () => {
    const relations = [rel("dedicated_to", "Test Deity")];
    const said = record({ summary: "Dedicated to test deity, in Test Town.", location: "Test Town", relations });
    expect(leadSentence(said, "en")).toBeNull();
    const partly = record({ summary: "A shrine in Test Town.", location: "Test Town", relations });
    expect(leadSentence(partly, "en")).toBe("A temple, dedicated to Test Deity.");
    // A place alone is not worth a second sentence beside a summary.
    expect(leadSentence(record({ summary: "Old.", location: "Test Town" }), "en")).toBeNull();
  });

  it("does not place a record in itself", () => {
    expect(leadSentence(record({ name: "Test Town", category: "places", type: "Location", location: "Test Town" }), "en")).toBeNull();
  });
});

describe("the hedge of a count", () => {
  const group = (total: number, monuments: number, extra: Partial<RelationGroup> = {}): RelationGroup => ({
    predicate: "dedicated_to",
    direction: "in",
    label: "dedicated_to",
    total,
    monuments,
    ...extra,
  });
  const incoming = (name: string, confidence: Confidence, category?: "monuments") =>
    rel("dedicated_to", name, { direction: "in", confidence, category });
  const deity = (relations: RecordRelation[], groups: RelationGroup[]) =>
    record({ category: "deities", type: "Deity", relations, relationGroups: groups });

  it("comes from the counted records alone, by the weakest of them", () => {
    const festivals = [incoming("Test A", "certain"), incoming("Test B", "certain")];
    const mixed = deity([...festivals, incoming("Test C", "speculative", "monuments")], [group(3, 1)]);
    expect(leadSentence(mixed, "en")).toBe("A deity with 1 monument possibly dedicated to them.");
    const sure = deity(
      [incoming("Test C", "certain", "monuments"), incoming("Test A", "speculative")],
      [group(2, 1)],
    );
    expect(leadSentence(sure, "en")).toBe("A deity with 1 monument dedicated to them.");
  });

  it("takes the backend's word for links the page does not hold", () => {
    const held = [incoming("Test C", "certain", "monuments")];
    const large = deity(held, [group(200, 200, { confidence: "likely", monumentConfidence: "likely" })]);
    expect(leadSentence(large, "en")).toBe("A deity with 200 monuments probably dedicated to them.");
  });
});

describe("the order of traditions", () => {
  const holds = (name: string, linked: number) => ({ ...rel("has_religious_tradition", name), targetLinked: linked });

  it("puts the most widely held first, then by name", () => {
    const deity = record({
      category: "deities",
      type: "Deity",
      relations: [holds("Test Shaivism", 4), holds("Test Jainism", 4), holds("Test Hinduism", 90)],
    });
    expect(leadSentence(deity, "en")).toBe("A deity, associated with Test Hinduism, Test Jainism and Test Shaivism.");
  });
});
