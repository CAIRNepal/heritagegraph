import { describe, expect, it } from "vitest";

import { FIGURES } from "./figures";
import { COMPLETE_AT, FillTracker, GRID, nextState, TAKEOVER_AT } from "./fill-tracker";
import { parseHex, PointerSampler } from "./input";
import { createRng, dropRadius, scrollFrontHeight, scrollProgress, stepFade } from "./math";

const rect = (top: number, height = 400) => ({ left: 0, top, width: 300, height });

describe("scrollProgress", () => {
  it("enter: 0 below the fold, 1 when the figure centre reaches the viewport centre", () => {
    expect(scrollProgress(rect(900), 900, "enter")).toBe(0);
    expect(scrollProgress(rect(250), 900, "enter")).toBe(1); // centre at 450
    const mid = scrollProgress(rect(600), 900, "enter");
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });
  it("enter: rises monotonically as the figure scrolls up", () => {
    let last = -1;
    for (let top = 900; top >= 250; top -= 50) {
      const p = scrollProgress(rect(top), 900, "enter");
      expect(p).toBeGreaterThanOrEqual(last);
      last = p;
    }
  });
  it("pass: 0 at rest, 1 once scrolled by 90% of the figure height, and recedes on scroll back", () => {
    expect(scrollProgress(rect(100), 900, "pass", 100)).toBe(0);
    expect(scrollProgress(rect(100 - 360), 900, "pass", 100)).toBe(1);
    expect(scrollProgress(rect(100 - 180), 900, "pass", 100)).toBeCloseTo(0.5);
    expect(scrollProgress(rect(100 + 50), 900, "pass", 100)).toBe(0);
  });
});

describe("scroll front", () => {
  it("is 0 at rest and covers the whole figure at full progress", () => {
    expect(scrollFrontHeight(0)).toBe(0);
    expect(scrollFrontHeight(1)).toBeGreaterThanOrEqual(1);
  });
});

describe("rng", () => {
  it("is deterministic for a seed", () => {
    const a = createRng(42);
    const b = createRng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(createRng(1)()).not.toBe(createRng(2)());
  });
});

describe("drop sizing", () => {
  it("slow is big, fast is small", () => {
    expect(dropRadius(0)).toBe(90);
    expect(dropRadius(5)).toBe(40);
  });
});

describe("FillTracker", () => {
  const full = () => {
    const t = new FillTracker();
    t.setMask(new Uint8Array(GRID * GRID).fill(1));
    return t;
  };
  it("starts empty and counts only the mask", () => {
    const t = full();
    expect(t.coverage(0)).toBe(0);
    const half = new Uint8Array(GRID * GRID);
    half.fill(1, 0, (GRID * GRID) / 2); // top half only
    t.setMask(half);
    t.stamp(0.5, 0.25, 0.6);
    expect(t.coverage(0)).toBeGreaterThan(0.9);
  });
  it("ink stays: coverage never drops without scroll, and grows with drops", () => {
    const t = full();
    let last = 0;
    for (const [u, v] of [[0.2, 0.2], [0.8, 0.2], [0.5, 0.5], [0.2, 0.8], [0.8, 0.8]]) {
      t.stamp(u, v, 0.3);
      const c = t.coverage(0);
      expect(c).toBeGreaterThanOrEqual(last);
      last = c;
    }
    expect(last).toBeGreaterThan(0.6);
  });
  it("scroll ink alone completes the figure and recedes on scroll back", () => {
    const t = full();
    expect(t.coverage(1)).toBeGreaterThanOrEqual(COMPLETE_AT);
    expect(t.coverage(0.3)).toBeLessThan(t.coverage(0.6));
    expect(t.coverage(0)).toBe(0);
  });
  it("isNearMask ignores empty space", () => {
    const t = new FillTracker();
    const m = new Uint8Array(GRID * GRID);
    m[0] = 1;
    t.setMask(m);
    expect(t.isNearMask(0.01, 0.01, 0.05)).toBe(true);
    expect(t.isNearMask(0.9, 0.9, 0.05)).toBe(false);
  });
});

describe("nextState", () => {
  it("moves dormant to filling to complete and never regresses", () => {
    expect(nextState("dormant", 0)).toBe("dormant");
    expect(nextState("dormant", 0.3)).toBe("filling");
    expect(nextState("filling", COMPLETE_AT)).toBe("complete");
    expect(nextState("complete", 0)).toBe("complete");
    expect(nextState("revealed", 0.2)).toBe("revealed");
  });
});

describe("PointerSampler", () => {
  it("spawns a drop only after travelling a third of the radius", () => {
    const s = new PointerSampler();
    const a = s.sample(0, 0, 0);
    expect(s.takeDrop(a.speed)).not.toBeNull(); // first drop is immediate
    const b = s.sample(3, 0, 16);
    expect(s.takeDrop(b.speed)).toBeNull();
    const c = s.sample(60, 0, 32);
    expect(s.takeDrop(c.speed)).not.toBeNull();
  });
});

describe("parseHex", () => {
  it("parses hex and falls back on anything else", () => {
    expect(parseHex("#fff")).toEqual([1, 1, 1]);
    expect(parseHex(" #14130e ")[0]).toBeCloseTo(20 / 255);
    expect(parseHex("rgb(0,0,0)", [0.5, 0.5, 0.5])).toEqual([0.5, 0.5, 0.5]);
  });
});

describe("figure manifest", () => {
  for (const [id, g] of Object.entries(FIGURES)) {
    it(`${id}: id matches, every subpath closed, within the size budget`, () => {
      expect(g.id).toBe(id);
      const subpaths = g.mask.split("M").filter(Boolean);
      expect(subpaths.length).toBeGreaterThan(0);
      for (const sp of subpaths) expect(sp.trim().endsWith("Z")).toBe(true);
      expect(g.mask.length).toBeLessThan(15 * 1024);
      expect((g.detail ?? "").length).toBeLessThan(25 * 1024);
    });
    it(`${id}: every subpath winds the same way, so overlaps union instead of cancelling`, () => {
      const signs = g.mask.split("M").filter(Boolean).map((sp) => {
        // Endpoints only: enough to get the sign of the shoelace sum.
        const pts: Array<[number, number]> = [];
        let x = 0;
        let y = 0;
        const re = /([MLHVQA])([^MLHVQAZ]*)/g;
        const first = sp.match(/^[-\d.]+,[-\d.]+/)![0].split(",").map(Number);
        [x, y] = first as [number, number];
        pts.push([x, y]);
        for (const [, cmd, args] of ("L" + sp.slice(first.join(",").length)).matchAll(re)) {
          const n = args.trim().split(/[\s,]+/).filter(Boolean).map(Number);
          if (cmd === "H") x = n[0];
          else if (cmd === "V") y = n[0];
          else if (cmd === "L") [x, y] = [n[0], n[1]];
          else if (cmd === "Q") [x, y] = [n[2], n[3]];
          else if (cmd === "A") [x, y] = [n[5], n[6]];
          pts.push([x, y]);
        }
        let area = 0;
        for (let i = 0; i < pts.length; i++) {
          const [x1, y1] = pts[i];
          const [x2, y2] = pts[(i + 1) % pts.length];
          area += x1 * y2 - x2 * y1;
        }
        return Math.sign(area);
      });
      expect(new Set(signs).size).toBe(1);
    });
    it(`${id}: seeds lie inside the figure`, () => {
      expect(g.seeds.length).toBeGreaterThanOrEqual(3);
      for (const [u, v] of g.seeds) {
        expect(u).toBeGreaterThanOrEqual(0);
        expect(u).toBeLessThanOrEqual(1);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    });
  }
});

describe("one figure at a time", () => {
  it("a figure dries away over about 1.6 s and returns in about half a second", () => {
    let fade = 1;
    for (let i = 0; i < 16; i++) fade = stepFade(fade, 0, 0.1);
    expect(fade).toBeLessThan(0.01);
    expect(stepFade(1, 0, 0.8)).toBeCloseTo(0.5);
    expect(stepFade(0, 1, 0.25)).toBeCloseTo(0.5);
    expect(stepFade(0.9, 1, 1)).toBe(1);
    expect(stepFade(0.1, 0, 1)).toBe(0);
  });
  it("a tracker forgets its ink on reset, and cursor-only coverage crosses the takeover threshold only with real ink", () => {
    const t = new FillTracker();
    expect(t.coverage(0)).toBe(0);
    t.stamp(0.5, 0.5, 0.2, 1);
    expect(t.coverage(0)).toBeGreaterThanOrEqual(TAKEOVER_AT);
    t.reset();
    expect(t.coverage(0)).toBe(0);
    t.stamp(0.5, 0.5, 0.02, 1);
    expect(t.coverage(0)).toBeLessThan(TAKEOVER_AT);
  });
});
