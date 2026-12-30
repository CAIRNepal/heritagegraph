import { describe, expect, it } from "vitest";

import { activeValue, filterGroups, withFilter } from "@/components/explore/ExploreFilters";
import { buildExploreHref, parseExploreParams } from "@/lib/explore-params";
import { languageName } from "@/lib/language-name";
import type { BrowseResult } from "@/lib/record-source";

const result = (facets: BrowseResult["facets"]): BrowseResult => ({
  items: [],
  total: 0,
  page: 1,
  totalPages: 1,
  counts: {} as BrowseResult["counts"],
  countries: [],
  facets,
});

describe("collection filters", () => {
  it("reads only the filters of the category asked for", () => {
    const params = parseExploreParams({ category: "manuscripts", script: "Ranjana", material: "x" });
    expect(params.collection).toEqual({ script: "Ranjana" });
    expect(parseExploreParams({ category: "monuments", script: "Ranjana" }).collection).toBeUndefined();
  });

  it("drops them when the tab changes", () => {
    const params = parseExploreParams({ category: "manuscripts", language: "Sanskrit" });
    expect(buildExploreHref(params)).toBe("/explore?category=manuscripts&language=Sanskrit");
    expect(buildExploreHref({ ...params, category: "documents" })).toBe("/explore?category=documents&language=Sanskrit");
    expect(buildExploreHref({ ...params, category: "objects" })).toBe("/explore?category=objects");
  });

  it("turns one filter on and off, back on the first page", () => {
    const params = parseExploreParams({ category: "objects", material: "Bronze", page: "3" });
    const off = withFilter(params, "material", undefined);
    expect(off.page).toBe(1);
    expect(activeValue(off, "material")).toBeUndefined();
    expect(buildExploreHref(withFilter(params, "keeper", "A museum"))).toContain("keeper=A+museum");
  });

  it("offers a category's own type filter instead of the general one", () => {
    const facets = {
      place: [],
      period: [],
      type: [{ value: "Folio", count: 2 }],
      collection: { object_type: [{ value: "Folio", count: 2 }] },
    };
    const keys = filterGroups(parseExploreParams({ category: "objects" }), result(facets)).map((g) => g.key);
    expect(keys).toEqual(["object_type"]);
  });

  it("keeps any page number for the backend to judge", () => {
    expect(parseExploreParams({ category: "manuscripts", page: "146" }).page).toBe(146);
    // Every list together stops at the window.
    expect(parseExploreParams({ page: "146" }).page).toBe(25);
  });

  it("names a language given only as its code", () => {
    expect(languageName("mr")).toBe("Marathi");
    expect(languageName("Sanskrit")).toBe("Sanskrit");
  });
});
