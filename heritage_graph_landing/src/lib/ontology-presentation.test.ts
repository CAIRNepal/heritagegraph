import { describe, expect, it } from "vitest";

import { toRecord } from "@/lib/catalog-mapping";
import { containingPlace, holdings, placeOf, projector, whereLabel } from "@/lib/record-insights";
import { apiRecord } from "@/test/fixtures";

const relation = (over: Record<string, unknown> = {}, target: Record<string, unknown> = {}) => ({
  predicate: "has_current_location",
  label: "Located at",
  direction: "out" as const,
  source_citation: "",
  syncretic_type: "",
  ...over,
  target: {
    id: "hg-location-1",
    wikidata_id: null,
    name: "Test Square",
    category: "places",
    class_label: "Place",
    type: "",
    image: null,
    linkable: true,
    ...target,
  },
});

const record = (over: Parameters<typeof apiRecord>[0] = {}) =>
  toRecord(apiRecord({ location: "", facts: [], relations: [], events: [], country: "NP", ...over }));

describe("where a record is", () => {
  it.each(["traditions", "deities"])("never falls back to the country for %s", (category) => {
    expect(whereLabel(record({ category }))).toBe("");
  });

  it.each(["traditions", "deities"])("does not ask %s for a location", (category) => {
    expect(holdings(record({ category })).map((h) => h.key)).not.toContain("place");
  });

  it("still names the country for a monument with no place", () => {
    expect(whereLabel(record({ category: "monuments" }))).toBe("Nepal");
  });

  it("does not present a hypothesised location as the location", () => {
    const r = record({ relations: [relation({ predicate: "hypothesized_location", label: "Possibly located at" })] });
    expect(placeOf(r)).toBe("");
    expect(r.origin).toBe("");
    expect(containingPlace(r)).toBeUndefined();
  });

  it("finds the linked place a record is actually in", () => {
    expect(containingPlace(record({ relations: [relation()] }))?.slug).toBe("hg-location-1");
    expect(containingPlace(record({ relations: [relation({}, { linkable: false })] }))).toBeUndefined();
  });
});

describe("relation targets", () => {
  it("show the type the record holds, else its class", () => {
    const [typed, plain] = record({
      relations: [
        relation({}, { type: "Stupa", class_label: "Architectural structure" }),
        relation({}, { id: "hg-location-2", class_label: "Architectural structure" }),
      ],
    }).relations;
    expect([typed.target.classLabel, plain.target.classLabel]).toEqual(["Stupa", "Architectural structure"]);
  });

  it("link a tradition tag to the tradition's page", () => {
    const r = record({
      relations: [
        relation({ predicate: "has_religious_tradition" }, { id: "hg-tradition-1", category: "traditions", name: "Test Way" }),
      ],
    });
    expect(r.themes).toEqual([{ kind: "culture", label: "Test Way", slug: "hg-tradition-1" }]);
  });
});

describe("timeline wording and order", () => {
  it("says what happened at this place instead of joining two labels", () => {
    const r = record({
      category: "places",
      relations: [
        relation({ label: "Place of", direction: "in" }, { name: "Test Temple", date: "1943", date_label: "Built" }),
        relation({ label: "Place of", direction: "in" }, { id: "hg-structure-2", name: "Test Shrine", date: "1950", date_label: "Built" }),
      ],
    });
    expect(r.timeline[0].events[0]).toMatchObject({ title: "Test Temple", summary: "", here: "Built" });
  });

  const event = (name: string, earliest: string, latest: string) => ({
    type: "production",
    label: "Production",
    name,
    date: earliest || latest,
    date_earliest: earliest,
    date_latest: latest,
    parts: [],
    source_citation: "",
  });

  it("sorts 17XX as the 1700s and keeps which end of a date is known", () => {
    const [era] = record({
      events: [event("Century", "17XX", "17XX"), event("Early", "", "1650"), event("Late", "1801", "")],
    }).timeline;
    expect(era.events.map((e) => e.title)).toEqual(["Early", "Century", "Late"]);
    expect(era.events[0]).toMatchObject({ type: "production", earliest: "", latest: "1650" });
  });
});

describe("locator map", () => {
  it("projects to rounded numbers so server and browser render the same markup", () => {
    const { project, height } = projector(640);
    for (const v of [...project(85.3240123, 27.7172456), height]) expect(Math.round(v * 100) / 100).toBe(v);
  });
});
