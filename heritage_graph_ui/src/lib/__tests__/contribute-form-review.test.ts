import { describe, expect, it } from "vitest";

import registry from "@/lib/ontology/registry.generated.json";
import type { OntologyField } from "@/lib/ontology/types";
import {
  contributeFieldRank,
  withContributePlainCopy,
} from "@/lib/ontology/contribute-plain-copy";
import {
  composeCoordinate,
  parseCoordinate,
  parseCoordinatePair,
} from "@/components/ontology-form/coordinate-digits";

const fieldsOf = (key: string): OntologyField[] =>
  (registry as unknown as { classes: Record<string, { fields: OntologyField[] }> }).classes[key]
    ?.fields ?? [];

describe("coordinate digits", () => {
  it("round-trips a stored coordinate through the boxes", () => {
    for (const [value, axis] of [
      ["27.774670", "lat"],
      ["85.324000", "lng"],
      ["-33.868800", "lat"],
      ["-118.243700", "lng"],
    ] as const) {
      expect(composeCoordinate(parseCoordinate(value, axis))).toBe(value);
    }
  });

  it("splits degrees and decimals into fixed boxes", () => {
    const d = parseCoordinate("27.7172", "lat");
    expect(d.negative).toBe(false);
    expect(d.degrees).toEqual(["2", "7"]);
    expect(d.decimals).toEqual(["7", "1", "7", "2", "", ""]);
  });

  it("accepts a comma as the decimal mark and drops extra decimals", () => {
    const d = parseCoordinate("27,12345678", "lat");
    expect(composeCoordinate(d)).toBe("27.123456");
  });

  it("right-aligns short degrees and drops the padding again", () => {
    const d = parseCoordinate("77.909267", "lng");
    expect(d.degrees).toEqual(["0", "7", "7"]);
    expect(composeCoordinate(d)).toBe("77.909267");
    expect(composeCoordinate(parseCoordinate("0.5", "lat"))).toBe("0.5");
  });

  it("is empty when no digit is filled", () => {
    expect(composeCoordinate(parseCoordinate("", "lng"))).toBe("");
  });

  it("reads a pasted latitude and longitude pair", () => {
    expect(parseCoordinatePair("27.7172, 85.3240")).toEqual(["27.7172", "85.3240"]);
    expect(parseCoordinatePair("27.7172 85.3240")).toEqual(["27.7172", "85.3240"]);
    expect(parseCoordinatePair("-33.86;151.2")).toEqual(["-33.86", "151.2"]);
    expect(parseCoordinatePair("27.7172")).toBeNull();
    expect(parseCoordinatePair("Kathmandu")).toBeNull();
  });
});

describe("contribute name field", () => {
  const name: OntologyField = { key: "name", label: "Name", type: "text" } as OntologyField;

  it("names the heritage record, not the contributor", () => {
    const copy = withContributePlainCopy(name, { classKey: "structure" });
    expect(copy?.label).toBe("Name of this building or temple");
    expect(copy?.description).toMatch(/Not your own name/);
  });

  it("falls back to a generic subject for unknown classes", () => {
    expect(withContributePlainCopy(name)?.label).toBe("Name of the heritage item");
  });

  it("asks for the record's name before any relation on structure", () => {
    const sorted = [...fieldsOf("structure")].sort(
      (a, b) => contributeFieldRank(a) - contributeFieldRank(b) || (a.order ?? 99) - (b.order ?? 99),
    );
    expect(sorted[0]?.key).toBe("name");
  });
});

describe("structure type question", () => {
  const field = fieldsOf("structure").find((f) => f.key === "structure_type")!;

  it("is a single choice from the values the structure API accepts", () => {
    const shaped = withContributePlainCopy(field, { classKey: "structure" });
    expect(shaped?.type).toBe("select");
    expect(shaped?.multivalued).toBe(false);
    expect(shaped?.options?.map((o) => o.value)).toEqual([
      "Temple", "Stupa", "Chaitya", "Pati", "Sattal", "Dharmashala", "DhungeDhara", "Pokhari", "Other",
    ]);
  });

  it("does not change the field for other classes", () => {
    expect(withContributePlainCopy(field, { classKey: "monument" })?.type).toBe("relation");
  });
});
