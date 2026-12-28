import { describe, expect, it } from "vitest";

import type { RecordRelation } from "@/lib/heritage-record";
import type { RelatedRecord } from "@/lib/record-source";

import { neighbourhood } from "./neighbourhood";

const to = (label: string, name: string, slug?: string, category?: "deities"): RecordRelation => ({
  predicate: label,
  label,
  direction: "out",
  target: { name, slug, category, classLabel: "Test" },
});
const shares = (name: string, deity: string): RelatedRecord => ({
  slug: `hg-structure-${name}`,
  name,
  nameNe: "",
  category: "monuments",
  summary: "",
  type: "Temple",
  location: "",
  country: "",
  because: [{ kind: "deity", slug: deity, name: "Test Deity" }],
});

describe("the neighbourhood graph's data", () => {
  it("groups direct relations by label and counts what it does not draw", () => {
    const relations = Array.from({ length: 8 }, (_, i) => to("Invokes", `Test ${i}`, `hg-deity-${i}`));
    const graph = neighbourhood(
      relations,
      [{ predicate: "Invokes", direction: "out", label: "Invokes", total: 30 }],
      [],
    );
    expect(graph.groups).toHaveLength(1);
    expect(graph.groups[0].nodes).toHaveLength(5);
    expect(graph.groups[0].more).toBe(25);
    expect(graph.hidden).toBe(0);
  });

  it("caps the groups and says how many links those held", () => {
    const relations = Array.from({ length: 7 }, (_, i) => to(`Label ${i}`, `Test ${i}`));
    const graph = neighbourhood(relations, undefined, []);
    expect(graph.groups).toHaveLength(5);
    expect(graph.hidden).toBe(2);
  });

  it("goes one hop further only through what both records share", () => {
    const relations = [to("Dedicated to", "Test Deity", "hg-deity-1", "deities"), to("Part of", "Test Whole", "hg-structure-1")];
    const graph = neighbourhood(relations, undefined, [shares("one", "hg-deity-1"), shares("two", "hg-deity-9")]);
    expect(graph.groups[0].nodes[0].beyond.map((n) => n.name)).toEqual(["one"]);
    expect(graph.groups[1].nodes[0].beyond).toEqual([]);
    const town = { ...shares("three", "hg-location-1") };
    town.because = [{ kind: "location", slug: "hg-location-1", name: "Test Town" }];
    const at = neighbourhood([to("Located at", "Test Town", "hg-location-1")], undefined, [town]);
    expect(at.groups[0].nodes[0].beyond).toEqual([]);
  });
});
