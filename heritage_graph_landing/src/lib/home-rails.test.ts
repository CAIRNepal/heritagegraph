import { describe, expect, it } from "vitest";
import type { HeritageCategory, HeritageRecord } from "./heritage-record";
import { selectHomeRails } from "./home-rails";

const rec = (slug: string, category: HeritageCategory) => ({ slug, category }) as HeritageRecord;

const records = [
  rec("a", "monuments"),
  rec("b", "festivals"),
  rec("c", "monuments"),
  rec("d", "festivals"),
  rec("e", "persons"),
];

describe("selectHomeRails", () => {
  it("features the first record and lists the next as up next, keeping editorial order", () => {
    const r = selectHomeRails(records, { upNext: 2 });
    expect(r.featured?.slug).toBe("a");
    expect(r.upNext.map((x) => x.slug)).toEqual(["b", "c"]);
  });

  it("builds a featured rail then category rails in editorial order, skipping empty categories", () => {
    const r = selectHomeRails(records, { featuredLimit: 3 });
    expect(r.rails.map((x) => x.key)).toEqual(["featured", "monuments", "festivals", "persons"]);
    expect(r.rails[0].items.map((x) => x.slug)).toEqual(["a", "b", "c"]);
    expect(r.rails[2].items.map((x) => x.slug)).toEqual(["b", "d"]);
  });

  it("returns no featured record and no rails when empty", () => {
    expect(selectHomeRails([])).toEqual({ featured: undefined, upNext: [], rails: [] });
  });

  it("exposes no rating or rank on rail items", () => {
    const r = selectHomeRails(records);
    expect(JSON.stringify(r)).not.toMatch(/rating|rank|score/i);
  });
});
