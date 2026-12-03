import { describe, expect, it } from "vitest";

import { clampPercent, partitionGallery, stepIndex } from "./evidence";

describe("partitionGallery", () => {
  it("shows all items when within the limit", () => {
    expect(partitionGallery([1, 2, 3], 5)).toEqual({ visible: [1, 2, 3], hiddenCount: 0 });
  });
  it("reports the +N remainder when over the limit", () => {
    expect(partitionGallery([1, 2, 3, 4, 5, 6], 4)).toEqual({ visible: [1, 2, 3, 4], hiddenCount: 2 });
  });
});

describe("stepIndex", () => {
  it("wraps around both ends", () => {
    expect(stepIndex(0, -1, 3)).toBe(2);
    expect(stepIndex(2, 1, 3)).toBe(0);
    expect(stepIndex(1, 1, 3)).toBe(2);
  });
});

describe("clampPercent", () => {
  it("keeps the slider position within 0 to 100", () => {
    expect(clampPercent(-5)).toBe(0);
    expect(clampPercent(140)).toBe(100);
    expect(clampPercent(42)).toBe(42);
  });
});
