import { describe, expect, it } from "vitest";

import { apiImage, makeRecord } from "@/test/fixtures";

import { recordJsonLd, recordUrl, serializeJsonLd } from "./json-ld";

const SITE = "https://heritage.example";

describe("recordJsonLd", () => {
  it("describes a monument with its Wikidata identity, image and coordinates", () => {
    const [entity] = recordJsonLd(
      makeRecord({ media: [apiImage()], coordinates: { lat: 27.71, lng: 85.35 } }),
      SITE,
    ) as Record<string, unknown>[];
    expect(entity["@type"]).toBe("LandmarksOrHistoricalBuildings");
    expect(entity["@id"]).toBe(`${SITE}/heritage/Q380384`);
    expect(entity.sameAs).toEqual(["https://www.wikidata.org/entity/Q380384"]);
    expect(entity.geo).toMatchObject({ latitude: 27.71, longitude: 85.35 });
    expect((entity.image as string[])[0]).toContain("960px");
  });

  it("uses a type that fits each category and leaves out fields it does not have", () => {
    const [festival] = recordJsonLd(makeRecord({ category: "festivals", wikidata_id: null, name_ne: "" }), SITE) as Record<
      string,
      unknown
    >[];
    expect(festival["@type"]).toBe("Festival");
    expect(festival).not.toHaveProperty("sameAs");
    expect(festival).not.toHaveProperty("alternateName");
    expect(festival).not.toHaveProperty("geo");
  });

  it("adds a breadcrumb that ends at the record", () => {
    const [, crumbs] = recordJsonLd(makeRecord(), SITE) as { itemListElement: { name: string; item: string }[] }[];
    expect(crumbs.itemListElement.map((i) => i.name)).toEqual(["Home", "Monuments", "Pashupatinath Temple"]);
    expect(crumbs.itemListElement[2].item).toBe(recordUrl(SITE, "Q380384"));
  });
});

describe("serializeJsonLd", () => {
  it("cannot be broken out of its script tag by record text", () => {
    const out = serializeJsonLd({ name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("</script>");
    expect(JSON.parse(out).name).toBe("</script><script>alert(1)</script>");
  });
});
