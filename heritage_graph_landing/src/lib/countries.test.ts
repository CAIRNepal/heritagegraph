import { describe, expect, it } from "vitest";

import { countryName, isCountryCode, placeWithin } from "./countries";
import { buildExploreHref, parseExploreParams } from "./explore-params";

describe("countries", () => {
  it("names a code in English and falls back to the code", () => {
    expect(countryName("np")).toBe("Nepal");
    expect(countryName("TR")).toMatch(/T[uü]rkiye|Turkey/);
    expect(countryName("ZZ")).toBe("ZZ");
  });

  it("accepts only two-letter codes", () => {
    expect(isCountryCode("NP")).toBe(true);
    expect(isCountryCode("nepal")).toBe(false);
    expect(isCountryCode("N1")).toBe(false);
  });

  it("reads and writes the country explore parameter", () => {
    expect(parseExploreParams({ country: "tr" }).country).toBe("TR");
    expect(parseExploreParams({ country: "<script>" }).country).toBeUndefined();
    expect(buildExploreHref({ country: "NP", category: "festivals" })).toBe("/explore?category=festivals&country=NP");
  });
});

describe("placeWithin", () => {
  it("drops the country only when the list is already limited to it", () => {
    expect(placeWithin("Fatih, İstanbul, Türkiye", "TR")).toBe("Fatih, İstanbul");
    expect(placeWithin("Fatih, İstanbul, Türkiye", undefined)).toBe("Fatih, İstanbul, Türkiye");
    expect(placeWithin("Patan", "NP")).toBe("Patan");
    expect(placeWithin("Fatih, Türkiye", "NP")).toBe("Fatih, Türkiye");
  });
});
