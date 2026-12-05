import { describe, expect, it } from "vitest";

import { buildExploreHref, parseExploreParams } from "./explore-params";

describe("parseExploreParams", () => {
  it("accepts a valid category, query and page", () => {
    expect(parseExploreParams({ category: "festivals", q: " indra ", page: "3" })).toEqual({
      category: "festivals",
      q: "indra",
      page: 3,
    });
  });

  it("falls back to safe defaults for junk", () => {
    expect(parseExploreParams({ category: "admin", page: "-4" })).toEqual({ category: undefined, q: "", page: 1 });
    expect(parseExploreParams({ page: "abc" }).page).toBe(1);
    expect(parseExploreParams({}).page).toBe(1);
  });

  it("bounds the page and the query length so requests stay inside the backend window", () => {
    expect(parseExploreParams({ page: "9999" }).page).toBe(25);
    expect(parseExploreParams({ q: "x".repeat(500) }).q).toHaveLength(80);
  });

  it("takes the first value of a repeated parameter", () => {
    expect(parseExploreParams({ q: ["a", "b"], category: ["deities", "persons"] })).toMatchObject({
      q: "a",
      category: "deities",
    });
  });
});

describe("buildExploreHref", () => {
  it("omits defaults and encodes the query", () => {
    expect(buildExploreHref({})).toBe("/explore");
    expect(buildExploreHref({ q: "a b&c", category: "persons", page: 1 })).toBe("/explore?q=a+b%26c&category=persons");
    expect(buildExploreHref({ page: 2 })).toBe("/explore?page=2");
  });
});
