import { describe, expect, it } from "vitest";

import { generateGraph, nodeCount, quietFactor, REPEL_PUSH, REPEL_RADIUS, repelTarget, WRAP_MARGIN, wrapDelta, wrapX } from "./graph";

describe("generateGraph", () => {
  it("is deterministic for a seed and scales with area", () => {
    const a = generateGraph(42, 1440, 520);
    const b = generateGraph(42, 1440, 520);
    expect(a.nodes).toEqual(b.nodes);
    expect(a.edges).toEqual(b.edges);
    expect(nodeCount(1440, 520)).toBeGreaterThan(nodeCount(390, 700));
    expect(nodeCount(390, 700)).toBeGreaterThanOrEqual(40);
    expect(nodeCount(1440, 520)).toBeGreaterThanOrEqual(100);
  });
  it("connects every node, without duplicate or self edges", () => {
    const g = generateGraph(7, 1440, 520);
    const keys = g.edges.map(([a, b]) => (a < b ? `${a}-${b}` : `${b}-${a}`));
    expect(new Set(keys).size).toBe(keys.length);
    for (const [a, b] of g.edges) expect(a).not.toBe(b);
    for (const list of g.adj) expect(list.length).toBeGreaterThanOrEqual(3);
  });
  it("keeps nodes inside the band with a margin top and bottom", () => {
    const g = generateGraph(3, 1200, 500);
    for (const n of g.nodes) {
      expect(n.y).toBeGreaterThanOrEqual(500 * 0.08);
      expect(n.y).toBeLessThanOrEqual(500 * 0.92);
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x).toBeLessThanOrEqual(g.tile);
    }
  });
});

describe("wrap", () => {
  it("drifts left to right and wraps over the tile", () => {
    const tile = 1000;
    expect(wrapX(100, 50, tile)).toBe(150 - WRAP_MARGIN);
    expect(wrapX(980, 50, tile)).toBe(30 - WRAP_MARGIN);
    expect(wrapX(100, 50 + tile * 3, tile)).toBe(150 - WRAP_MARGIN);
  });
  it("measures the short way round the ring", () => {
    expect(wrapDelta(900, 1000)).toBe(-100);
    expect(wrapDelta(-900, 1000)).toBe(100);
    expect(wrapDelta(200, 1000)).toBe(200);
  });
});

describe("hit-testing and quiet zones", () => {
  it("pushes a node straight away from the pointer, hardest when close, and not at all beyond the radius", () => {
    const [nx] = repelTarget(100, 0, 0, 0);
    expect(nx).toBeGreaterThan(0);
    const [near] = repelTarget(20, 0, 0, 0);
    const [far] = repelTarget(150, 0, 0, 0);
    expect(near).toBeGreaterThan(far);
    expect(repelTarget(REPEL_RADIUS, 0, 0, 0)).toEqual([0, 0]);
    expect(repelTarget(0, 300, 0, 0)).toEqual([0, 0]);
    const [ux, uy] = repelTarget(0, -50, 0, 0);
    expect(ux).toBeCloseTo(0);
    expect(uy).toBeLessThan(0);
  });
  it("keeps every node clear of the pointer: the further out it starts, the further out it ends", () => {
    let last = 0;
    for (let d = 0; d < REPEL_RADIUS; d += 10) {
      const [dx] = repelTarget(d, 0, 0, 0);
      const finalDistance = d + dx;
      expect(finalDistance).toBeGreaterThanOrEqual(last - 1e-9);
      last = finalDistance;
    }
    expect(repelTarget(0, 0, 0, 0, 0)[0]).toBeCloseTo(REPEL_PUSH);
  });
  it("is 0 over text, 1 well away, and feathered between", () => {
    const q = [{ left: 100, top: 100, right: 300, bottom: 200 }];
    expect(quietFactor(150, 150, q)).toBe(0);
    expect(quietFactor(600, 150, q)).toBe(1);
    const mid = quietFactor(330, 150, q);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });
});
