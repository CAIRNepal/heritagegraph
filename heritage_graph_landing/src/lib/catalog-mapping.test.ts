import { describe, expect, it } from "vitest";

import type { ApiRelation } from "@/lib/catalog-api";
import { apiCard, apiImage, apiRecord, makeCard, makeRecord } from "@/test/fixtures";

import { toCard, toMedia, toRecord } from "./catalog-mapping";

type RelationOverrides = Omit<Partial<ApiRelation>, "target"> & { target?: Partial<ApiRelation["target"]> };

const relation = (over: RelationOverrides = {}): ApiRelation => ({
  predicate: "dedicated_to",
  label: "Dedicated to",
  direction: "out",
  source_citation: "",
  ...over,
  target: {
    id: "Q2055566",
    wikidata_id: "Q2055566",
    name: "Pashupati",
    category: "deities",
    class_label: "Deity",
    image: null,
    linkable: true,
    ...over.target,
  },
});

describe("toCard", () => {
  it("keeps the local name and its language", () => {
    const c = makeCard({ name_local: "İğneada Feneri", name_local_lang: "tr" });
    expect([c.nameLocal, c.nameLocalLang]).toEqual(["İğneada Feneri", "tr"]);
    expect(makeCard().nameLocal).toBeUndefined();
  });

  it("uses the Wikidata id as the url id and humanises the type", () => {
    const c = makeCard();
    expect(c.slug).toBe("Q380384");
    expect(c.type).toBe("Temple");
    expect(c.nameNe).toBe("पशुपतिनाथ मन्दिर");
  });

  it("falls back to the ontology class label when the record has no type", () => {
    expect(makeCard({ type: "" }).type).toBe("Architectural structure");
  });

  it("has no image when the backend has none, and an unknown category falls back safely", () => {
    expect(makeCard({ image: null }).image).toBeUndefined();
    expect(toCard(apiCard({ category: "weird" })).category).toBe("monuments");
  });
});

describe("toMedia", () => {
  it("keeps credit, licence and the source file, and never invents a description", () => {
    const m = toMedia(apiImage(), "Pashupatinath Temple", 0);
    expect(m.credit).toBe("A. Photographer · Wikimedia Commons");
    expect(m.licence).toBe("CC BY-SA 4.0");
    expect(m.sourceUrl).toContain("commons.wikimedia.org");
    expect(m.alt).toBe("Pashupatinath Temple");
    expect(toMedia(apiImage(), "Pashupatinath Temple", 2).alt).toBe("Pashupatinath Temple, image 3");
  });

  it("states plainly when the licence is unknown", () => {
    expect(toMedia(apiImage({ license: "", artist: "", source: "" }), "X", 0)).toMatchObject({
      licence: "Licence not stated",
      credit: "Wikimedia Commons",
    });
  });
});

describe("toRecord", () => {
  it("is grounded: it fills only what the data has and leaves everything else empty", () => {
    const r = makeRecord();
    expect(r.significance).toEqual([]);
    expect(r.timeline).toEqual([]);
    expect(r.reflections).toEqual([]);
    expect(r.sensitivity).toEqual([]);
    expect(r.faq).toEqual([]);
    expect(r.news).toEqual([]);
    expect(r.exhibition).toBeUndefined();
    expect(r.conservation).toBeUndefined();
  });

  it("carries ontology, identity and evidence", () => {
    const r = makeRecord();
    expect(r.wikidataId).toBe("Q380384");
    expect(r.ontology?.crmLabel).toBe("E22 Human-Made Object");
    expect(r.citations[0].name).toBe("Wikidata");
    expect(r.sources[0]).toContain("Wikidata");
  });

  it("uses the first paragraph as the summary and the rest as the essay", () => {
    const r = makeRecord({ paragraphs: ["Lead.", "More.", "Even more."] });
    expect(r.summary).toBe("Lead.");
    expect(r.essay?.paragraphs).toEqual(["More.", "Even more."]);
    expect(makeRecord({ paragraphs: ["Only."] }).essay).toBeUndefined();
    expect(makeRecord({ paragraphs: [] }).summary).toBe("");
  });

  it("derives the built date, place and tagline from facts", () => {
    const r = makeRecord({
      facts: [
        { label: "Built", value: "325" },
        { label: "Location", value: "Kathmandu" },
      ],
    });
    expect(r.period).toBe("325");
    expect(r.origin).toBe("Kathmandu");
    expect(r.tagline).toBe("Temple · Kathmandu");
    expect(r.catalogue).toHaveLength(2);
  });

  it("turns traditions into tags (not links) and linkable targets into connections", () => {
    const r = makeRecord({
      relations: [
        relation(),
        relation({
          predicate: "has_religious_tradition",
          label: "Tradition",
          target: { id: "", name: "Hinduism", category: null, class_label: "Tradition", linkable: false, wikidata_id: null },
        }),
      ],
    });
    expect(r.themes).toEqual([{ kind: "culture", label: "Hinduism" }]);
    expect(r.related).toEqual(["Q2055566"]);
    const tradition = r.relations.find((x) => x.predicate === "has_religious_tradition");
    expect(tradition?.target.slug).toBeUndefined();
  });

  it("drops relations whose far end has no name", () => {
    expect(makeRecord({ relations: [relation({ target: { name: "" } })] }).relations).toEqual([]);
  });

  it("keeps coordinates only when present", () => {
    expect(makeRecord().coordinates).toBeUndefined();
    expect(makeRecord({ coordinates: { lat: 27.7, lng: 85.3 } }).coordinates).toEqual({ lat: 27.7, lng: 85.3 });
  });

  it("maps every image of the record, first one as the lead", () => {
    const r = makeRecord({ media: [apiImage(), apiImage({ file: "Two.jpg" })] });
    expect(r.media.map((m) => m.id)).toEqual(["Temple.jpg", "Two.jpg"]);
    expect(apiRecord().media).toEqual([]);
  });
});

describe("toPeople and toTimeline", () => {
  const person = relation({
    predicate: "built_by",
    label: "Built by",
    target: { id: "hg-person-4", name: "Bhupatindra Malla", category: "persons", class_label: "Person", date: "1702", date_label: "Died" },
  });

  it("lists related person records with their role and dates", () => {
    const r = makeRecord({ relations: [person, relation()] });
    expect(r.people).toEqual([
      { slug: "hg-person-4", name: "Bhupatindra Malla", role: "Built by", category: "persons", dates: "died 1702" },
    ]);
  });

  it("builds a timeline only when at least two dated events are recorded, in year order", () => {
    expect(makeRecord({ facts: [{ label: "Built", value: "1702" }], relations: [] }).timeline).toEqual([]);
    const r = makeRecord({
      facts: [{ label: "Built", value: "1702" }],
      relations: [{ ...person, target: { ...person.target, date: "1696", date_label: "Born" } }],
    });
    expect(r.timeline).toHaveLength(1);
    expect(r.timeline[0].events.map((e) => e.date)).toEqual(["1696", "1702"]);
    expect(r.timeline[0].events[0]).toMatchObject({ title: "Bhupatindra Malla", summary: "Built by · Born" });
  });

  it("sorts BCE before CE", () => {
    const r = makeRecord({
      facts: [{ label: "When", value: "300 CE" }],
      relations: [{ ...person, target: { ...person.target, date: "200 BCE", date_label: "Born" } }],
    });
    expect(r.timeline[0].events.map((e) => e.date)).toEqual(["200 BCE", "300 CE"]);
  });
});

describe("citations", () => {
  const removed = {
    ...apiRecord().sources[0],
    status: "removed" as const,
    removed_at: "2026-03-05T00:00:00Z",
    removal_reason: "Withdrawn.",
    url: "",
  };

  it("keeps a removed source, flagged, with when and why", () => {
    const c = toRecord(apiRecord({ sources: [removed] })).citations[0];
    expect(c).toMatchObject({ removed: true, removedAt: "2026-03-05T00:00:00Z", removalReason: "Withdrawn." });
    expect(c.url).toBeUndefined();
  });

  it("maps author, year, kind and licence", () => {
    const c = toRecord(
      apiRecord({ sources: [{ ...apiRecord().sources[0], author: "A", year: "1990", licence: "CC BY 4.0" }] }),
    ).citations[0];
    expect(c).toMatchObject({ author: "A", year: "1990", licence: "CC BY 4.0", removed: false });
  });

  it("turns field provenance into readable rows and never drops an unknown field", () => {
    const rows = toRecord(
      apiRecord({ field_provenance: { labels: "Wikidata", some_new_field: "A survey" } }),
    ).fieldProvenance;
    expect(rows).toEqual([
      { field: "labels", label: "Names and labels", note: "Wikidata" },
      { field: "some_new_field", label: "Some new field", note: "A survey" },
    ]);
  });
});
