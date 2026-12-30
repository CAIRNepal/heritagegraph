import { describe, expect, it } from "vitest";

import {
  compassPoint,
  distanceKm,
  fromKathmandu,
  holdings,
  inNepalFrame,
  KATHMANDU,
  placeOf,
  plainYear,
  projector,
  yearsAgo,
} from "@/lib/record-insights";
import { apiImage, makeRecord } from "@/test/fixtures";

const TANSEN = { lat: 27.8678, lng: 83.5478 };

describe("dates", () => {
  it("reads only plain years", () => {
    expect(plainYear("1806")).toBe(1806);
    expect(plainYear("879 CE")).toBe(879);
    expect(plainYear("17th century")).toBeUndefined();
    expect(plainYear("1200–1768")).toBeUndefined();
  });

  it("says how long ago a plain year was", () => {
    const now = new Date("2026-12-04T00:00:00Z");
    expect(yearsAgo("1806", now)).toBe("220 years ago");
    expect(yearsAgo("2025", now)).toBe("1 year ago");
    expect(yearsAgo("2026", now)).toBeUndefined();
    expect(yearsAgo("Malla period", now)).toBeUndefined();
  });
});

describe("where", () => {
  it("measures and names the direction from Kathmandu", () => {
    expect(Math.round(distanceKm(KATHMANDU, TANSEN))).toBeGreaterThan(170);
    expect(Math.round(distanceKm(KATHMANDU, TANSEN))).toBeLessThan(180);
    expect(compassPoint(KATHMANDU, TANSEN)).toBe("west");
    expect(fromKathmandu(TANSEN)).toBe("About 175 km west of Kathmandu");
    expect(fromKathmandu({ lat: 27.71, lng: 85.31 })).toBe("In Kathmandu");
  });

  it("projects Nepal into a wide, short box and keeps points inside it", () => {
    const p = projector(600);
    expect(p.height).toBeLessThan(p.width * 0.65);
    const [x, y] = p.project(TANSEN.lng, TANSEN.lat);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(600);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(p.height);
    expect(inNepalFrame(TANSEN)).toBe(true);
    expect(inNepalFrame({ lat: 88, lng: 85 })).toBe(false);
  });

  it("finds the place from the located-at relation when the location field is empty", () => {
    const record = makeRecord({
      location: "",
      relations: [
        {
          predicate: "has_current_location",
          label: "Located at",
          direction: "out",
          source_citation: "",
          target: { id: "Q1499762", wikidata_id: "Q1499762", name: "Tansen", category: null, class_label: "Location", image: null, linkable: false },
        },
      ],
    });
    expect(placeOf(record)).toBe("Tansen");
  });
});

describe("holdings", () => {
  it("asks for a Nepali name only where the record may be Nepali", () => {
    const keys = (country: string) => holdings(makeRecord({ country })).map((h) => h.key);
    expect(keys("TR")).not.toContain("nepali");
    expect(keys("NP")).toContain("nepali");
    expect(keys("")).toContain("nepali");
  });

  it("lists what a thin record has and what it lacks", () => {
    const record = makeRecord({
      name_ne: "",
      labels: { en: "Amarnaryan Temple" },
      paragraphs: ["Hindu temple in Tansen, Nepal"],
      facts: [{ label: "Built", value: "1806" }],
      coordinates: TANSEN,
      media: [apiImage()],
    });
    const byKey = Object.fromEntries(holdings(record).map((h) => [h.key, h.detail]));
    expect(byKey.photo).toBe("1 photograph");
    expect(byKey.place).toBe("Mapped");
    expect(byKey.date).toBe("1806");
    expect(byKey.nepali).toBeUndefined();
    // One line is a label, not a description.
    expect(byKey.history).toBeUndefined();
    expect(byKey.links).toBeUndefined();
    expect(byKey.sources).toBe("Wikidata");
  });
});
