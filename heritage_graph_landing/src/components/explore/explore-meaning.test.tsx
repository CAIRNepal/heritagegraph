// @vitest-environment jsdom
// Every record here is invented test data.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { buildExploreHref, parseExploreParams, type ExploreParams } from "@/lib/explore-params";
import { mapFrame } from "@/lib/map-frame";
import type { BrowseResult } from "@/lib/record-source";
import { ExploreFilters, filterGroups } from "./ExploreFilters";
import { ExploreMap } from "./ExploreMap";
import { FilterChips } from "./FilterChips";

afterEach(cleanup);

const result = {
  countries: [],
  applied: { deity: { id: "hg-deity-7", name: "Test Deity" } },
  facets: {
    place: [{ value: "Test Town", count: 2 }],
    period: [],
    type: [
      { value: "Temple", count: 2 },
      { value: "Other", count: 1 },
    ],
    typeTree: [
      { value: "ReligiousStructure", label: "Religious structure", parent: "", count: 2 },
      { value: "Temple", label: "Temple", parent: "ReligiousStructure", count: 2 },
    ],
    related: {
      within: [{ value: "hg-location-3", name: "Test City", count: 3 }],
      deity: [{ value: "hg-deity-7", name: "Test Deity", count: 2 }],
    },
  },
} as unknown as BrowseResult;
const params = (over: Partial<ExploreParams> = {}): ExploreParams => ({ q: "", page: 1, ...over });

describe("explore parameters", () => {
  it("keeps record references and the map area, and drops anything else", () => {
    const parsed = parseExploreParams({ deity: "hg-deity-7", within: "Test City", view: "map", bbox: "85.1,27.6,85.4,27.8" });
    expect(parsed).toMatchObject({ deity: "hg-deity-7", view: "map", bbox: "85.1,27.6,85.4,27.8" });
    expect(parsed.within).toBeUndefined();
    expect(parseExploreParams({ view: "map", bbox: "1,2;drop" }).bbox).toBeUndefined();
    expect(buildExploreHref(parsed)).toBe("/explore?deity=hg-deity-7&view=map&bbox=85.1%2C27.6%2C85.4%2C27.8");
  });
});

describe("filters by meaning", () => {
  it("lists records by name, the type tree with its children, and linked places instead of text ones", () => {
    const groups = filterGroups(params(), result);
    expect(groups.map((g) => g.key)).toEqual(["within", "deity", "type"]);
    expect(groups[2].items.map((i) => [i.label, i.depth ?? null])).toEqual([
      ["Religious structure", 0],
      ["Temple", 1],
      ["Other", null],
    ]);
    render(<ExploreFilters params={params()} groups={groups} />);
    expect(screen.getByRole("link", { name: /Test City/ }).getAttribute("href")).toBe("/explore?within=hg-location-3");
  });

  it("names each active filter on a chip that removes it, never by identifier", () => {
    render(<FilterChips params={params({ deity: "hg-deity-7", type: "temple" })} result={result} />);
    const chip = screen.getByRole("link", { name: /Deity:\s*Test Deity\s*\(remove filter\)/ });
    expect(chip.getAttribute("href")).toBe("/explore?type=temple");
    expect(screen.getByRole("link", { name: /Type:\s*Temple/ })).toBeTruthy();
    cleanup();
    render(<FilterChips params={params({ festival: "hg-festival-9" })} />);
    expect(screen.getByRole("link").textContent).not.toContain("hg-festival");
  });
});

describe("the map of results", () => {
  it("frames an area with its points inside and a scale", () => {
    const frame = mapFrame([85.3, 27.7, 85.3, 27.7]);
    expect(frame.at(85.3, 27.7)).toEqual([400, 300]);
    expect(frame.scale.width).toBeLessThanOrEqual(200);
    expect(frame.meridians.length).toBeGreaterThan(2);
  });

  it("makes every marker a named link and lists records that share a spot", () => {
    render(
      <ExploreMap
        map={{
          bbox: [85.3, 27.6, 85.4, 27.8],
          mapped: 6,
          not_mapped: 2,
          clusters: [
            { lat: 27.8, lng: 85.3, count: 1, records: [{ id: "hg-structure-1", name: "Test North", category: "monuments" }] },
            { lat: 27.7, lng: 85.32, count: 2, bbox: "", records: [{ id: "hg-structure-2", name: "Test Twin", category: "monuments" }] },
            { lat: 27.6, lng: 85.4, count: 3, bbox: "85.3,27.5,85.5,27.7" },
          ],
        }}
        listHref="/explore"
        areaHref={(bbox) => (bbox ? `/explore?view=map&bbox=${bbox}` : "/explore?view=map")}
        narrowed={false}
      />,
    );
    expect(screen.getByRole("link", { name: "Test North: open record" }).getAttribute("href")).toBe("/heritage/hg-structure-1");
    expect(screen.getByRole("link", { name: /zoom in/ }).getAttribute("href")).toBe("/explore?view=map&bbox=85.3,27.5,85.5,27.7");
    expect(screen.getByRole("link", { name: /list them below/ }).getAttribute("href")).toBe("#spot-hg-structure-2");
    expect(screen.getByRole("link", { name: "Test Twin" })).toBeTruthy();
    expect(screen.getByText(/2 records have no location to show/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /as a list/ })).toBeTruthy();
  });
});
