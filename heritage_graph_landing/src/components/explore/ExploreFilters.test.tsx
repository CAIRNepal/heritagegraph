// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ExploreParams } from "@/lib/explore-params";
import type { BrowseResult } from "@/lib/record-source";
import { ExploreFilters, filterGroups } from "./ExploreFilters";

afterEach(cleanup);

const result = {
  countries: [
    { code: "TR", count: 20, categories: {} },
    { code: "NP", count: 5, categories: {} },
  ],
  facets: {
    place: Array.from({ length: 8 }, (_, i) => ({ value: `Place ${i}, Türkiye`, count: 9 - i })),
    type: [{ value: "Other", count: 3 }],
    period: [
      { value: "before-1000", count: 0 },
      { value: "after-1950", count: 4 },
    ],
  },
} as unknown as BrowseResult;
const params = (over: Partial<ExploreParams> = {}): ExploreParams => ({ q: "", page: 3, ...over });

describe("ExploreFilters", () => {
  it("leaves out empty options and a lone Other", () => {
    const groups = filterGroups(params(), result);
    expect(groups.map((g) => g.key)).toEqual(["country", "period", "place"]);
    expect(groups[1].items.map((i) => i.value)).toEqual(["after-1950"]);
  });

  it("keeps an active value the server no longer lists, so it can be removed", () => {
    const place = filterGroups(params({ place: "Patan" }), result).find((g) => g.key === "place");
    expect(place?.items[0]).toEqual({ value: "Patan", label: "Patan" });
  });

  it("links options from page 1 and lets the active one be removed", () => {
    const p = params({ country: "TR", q: "ev" });
    render(<ExploreFilters params={p} groups={filterGroups(p, result)} />);
    expect(screen.getByRole("link", { name: /Türkiye \(remove filter\)/ }).getAttribute("href")).toBe("/explore?q=ev");
    expect(screen.getByRole("link", { name: /Nepal/ }).getAttribute("href")).toBe("/explore?q=ev&country=NP");
    expect(screen.getByRole("link", { name: "Clear all filters" }).getAttribute("href")).toBe("/explore?q=ev");
    expect(screen.getByRole("link", { name: /^Place 0/ }).textContent).not.toContain("Türkiye");
    expect(screen.getByText("Show 2 more")).toBeTruthy();
  });
});
