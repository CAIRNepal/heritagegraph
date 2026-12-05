import { describe, expect, it } from "vitest";
import { makeCard } from "@/test/fixtures";
import type { HeritageCategory, RecordCard } from "./heritage-record";
import { dayNumber, imagesFirst, selectHomeRails } from "./home-rails";

const withImage = (slug: string, category: HeritageCategory): RecordCard => makeCard({ id: slug, category });
const withoutImage = (slug: string, category: HeritageCategory): RecordCard =>
  makeCard({ id: slug, category, image: null });

describe("imagesFirst", () => {
  it("puts records with an image first, keeps order otherwise and drops duplicates", () => {
    const out = imagesFirst([
      withoutImage("a", "monuments"),
      withImage("b", "monuments"),
      withImage("b", "monuments"),
      withImage("c", "monuments"),
    ]);
    expect(out.map((r) => r.slug)).toEqual(["b", "c", "a"]);
  });
});

describe("selectHomeRails", () => {
  const lists = {
    monuments: [withImage("m1", "monuments"), withImage("m2", "monuments"), withoutImage("m3", "monuments")],
    festivals: [withImage("f1", "festivals")],
    deities: [],
    persons: [withoutImage("p1", "persons")],
  };

  it("builds one rail per non-empty category in category order", () => {
    expect(selectHomeRails(lists).rails.map((r) => r.key)).toEqual(["monuments", "festivals", "persons"]);
  });

  it("features a record that has an image, and rotates with the seed", () => {
    expect(selectHomeRails(lists, { seed: 0 }).featured?.slug).toBe("m1");
    expect(selectHomeRails(lists, { seed: 1 }).featured?.slug).toBe("m2");
    expect(selectHomeRails(lists, { seed: 2 }).featured?.slug).toBe("f1");
    expect(selectHomeRails(lists, { seed: 3 }).featured?.slug).toBe("m1");
    expect(selectHomeRails(lists, { seed: -1 }).featured?.slug).toBe("f1");
  });

  it("lists up next from other categories first, never the featured record", () => {
    const r = selectHomeRails(lists, { seed: 0, upNext: 2 });
    expect(r.featured?.slug).toBe("m1");
    // f1 is the only other imaged category; the second pick tops up from the featured category.
    expect(r.upNext.map((x) => x.slug)).toEqual(["f1", "m2"]);
  });

  it("has no featured record when nothing has an image, and nothing at all when empty", () => {
    expect(selectHomeRails({ persons: [withoutImage("p1", "persons")] }).featured).toBeUndefined();
    expect(selectHomeRails({})).toEqual({ featured: undefined, upNext: [], rails: [] });
  });

  it("exposes no rating or rank", () => {
    expect(JSON.stringify(selectHomeRails(lists))).not.toMatch(/rating|rank|score/i);
  });
});

describe("dayNumber", () => {
  it("is stable within a day and changes at the next", () => {
    expect(dayNumber(new Date("2026-12-03T01:00:00Z"))).toBe(dayNumber(new Date("2026-12-03T23:00:00Z")));
    expect(dayNumber(new Date("2026-12-04T00:00:00Z"))).toBe(dayNumber(new Date("2026-12-03T00:00:00Z")) + 1);
  });
});
