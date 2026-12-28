import { describe, expect, it } from "vitest";

import { translate } from "@/i18n/translate";
import { BRANCH_FIGURES } from "./branch-figures";
import { brush, cubic } from "./brush";
import {
  CLUSTERS,
  GRAFTS,
  SLIDE_COUNT,
  TREE_SLUG,
  cameraFor,
  graftsOf,
  slideFromHash,
  slugOfSlide,
} from "./tree-data";

describe("World Heritage Tree data", () => {
  it("has eleven clusters and twelve grafts, starting at the Himalaya", () => {
    expect(CLUSTERS).toHaveLength(11);
    expect(GRAFTS).toHaveLength(12);
    expect(SLIDE_COUNT).toBe(12);
    expect(CLUSTERS[0].key).toBe("himalaya");
    expect(GRAFTS.map((g) => g.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });

  it("gives every slide a unique address that round-trips", () => {
    const slugs = Array.from({ length: SLIDE_COUNT }, (_, i) => slugOfSlide(i));
    expect(new Set(slugs).size).toBe(SLIDE_COUNT);
    slugs.forEach((s, i) => expect(slideFromHash(`#${s}`)).toBe(i));
    expect(slugOfSlide(0)).toBe(TREE_SLUG);
    expect(slideFromHash("#southeast-asia")).toBe(3);
    expect(slideFromHash("#main")).toBeNull();
  });

  it("joins only known clusters; knots sit inside one branch, lines between two", () => {
    const keys = new Set(CLUSTERS.map((c) => c.key));
    for (const g of GRAFTS) {
      g.joins.forEach((k) => expect(keys.has(k)).toBe(true));
      expect(g.joins.length).toBe(g.line === "knot" ? 1 : 2);
      expect(g.sources.length).toBeGreaterThan(0);
      g.sources.forEach((s) => expect(s.href).toMatch(/^https:\/\//));
    }
  });

  it("matches the plan's graft table for every branch", () => {
    const of = (k: Parameters<typeof graftsOf>[0]) => graftsOf(k).map((g) => g.n);
    expect(of("himalaya")).toEqual([1, 2, 3, 4]);
    // Graft 9 travels "via Europe" in the plan, but it joins Sub-Saharan Africa and the Americas.
    expect(of("europe")).toEqual([6, 10, 11]);
    expect(of("subSaharan")).toEqual([8, 9]);
    expect(of("centralSouthAmerica")).toEqual([9, 10]);
    expect(of("oceania")).toEqual([12]);
  });

  it("has a figure and English and Turkish copy for every cluster and graft", () => {
    for (const c of CLUSTERS) {
      expect(BRANCH_FIGURES[c.figure].d.length).toBeGreaterThan(20);
      for (const field of ["name", "short", "anchors", "intro"]) {
        const key = `tree.clusters.${c.key}.${field}`;
        expect(translate("en", key)).not.toBe(key);
        expect(translate("tr", key)).not.toBe(key);
      }
    }
    for (const g of GRAFTS) {
      for (const field of ["name", "summary", "when", "how"]) {
        const key = `tree.grafts.${g.n}.${field}`;
        expect(translate("en", key)).not.toBe(key);
        expect(translate("tr", key)).not.toBe(key);
      }
    }
  });
});

describe("camera", () => {
  it("shows the whole tree on slide 0", () => {
    expect(cameraFor(0)).toEqual({ x: 0, y: 0, scale: 1 });
  });

  it("never pans past the edge of the drawing", () => {
    for (let i = 1; i < SLIDE_COUNT; i++) {
      for (const compact of [false, true]) {
        const cam = cameraFor(i, compact);
        expect(cam.scale).toBeGreaterThan(1);
        expect(cam.x).toBeLessThanOrEqual(0);
        expect(cam.y).toBeLessThanOrEqual(0);
        expect(cam.x).toBeGreaterThanOrEqual((1 - cam.scale) * 100 - 1e-9);
        expect(cam.y).toBeGreaterThanOrEqual((1 - cam.scale) * 100 - 1e-9);
      }
    }
  });
});

describe("brush", () => {
  it("is deterministic, so server and client draw the same tree", () => {
    const pts = cubic([0, 0], [10, 20], [30, 20], [40, 0]);
    expect(brush(pts, { w0: 10, w1: 2, seed: 3 })).toBe(brush(pts, { w0: 10, w1: 2, seed: 3 }));
    expect(brush(pts, { w0: 10, w1: 2, seed: 3 })).toMatch(/^M[\d.,L-]+Z$/);
  });
});
