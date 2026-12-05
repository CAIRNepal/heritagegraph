import { describe, expect, it } from "vitest";

import { pickActiveSection } from "./scroll-spy";

describe("pickActiveSection", () => {
  const ids = ["overview", "provenance", "gallery"];

  it("falls back to the first section when none is visible", () => {
    expect(pickActiveSection(ids, new Set())).toBe("overview");
  });

  it("picks the earliest visible section in page order", () => {
    expect(pickActiveSection(ids, new Set(["gallery", "provenance"]))).toBe("provenance");
  });

  it("returns undefined for no sections", () => {
    expect(pickActiveSection([], new Set())).toBeUndefined();
  });
});
