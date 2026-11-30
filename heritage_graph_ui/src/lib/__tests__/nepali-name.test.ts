import { describe, expect, it } from "vitest";
import { nepaliNameFromRecord } from "@/lib/knowledge/entity-view-utils";

describe("nepaliNameFromRecord", () => {
  it("returns a Devanagari name from a conventional key", () => {
    expect(nepaliNameFromRecord({ name: "Hanuman Dhoka", name_ne: " हनुमान ढोका " })).toBe("हनुमान ढोका");
  });
  it("ignores values without Devanagari", () => {
    expect(nepaliNameFromRecord({ name_ne: "Hanuman Dhoka" })).toBeNull();
  });
  it("returns null when absent", () => {
    expect(nepaliNameFromRecord({ name: "x" })).toBeNull();
  });
});
