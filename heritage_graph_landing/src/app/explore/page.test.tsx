import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CatalogUnavailableError } from "@/lib/catalog-api";

const browse = vi.fn();
vi.mock("@/lib/record-source-instance", () => ({ recordSource: { browse: (...a: unknown[]) => browse(...a) } }));

import ExplorePage from "./page";

// Invented test data.
const result = {
  items: [{ slug: "hg-structure-1", name: "Test Temple", category: "monuments", type: "Temple", location: "", summary: "" }],
  total: 1,
  page: 1,
  totalPages: 1,
  counts: { monuments: 1 },
  facets: { place: [], type: [], period: [] },
  countries: [],
};
const open = async (query: Record<string, string>) =>
  renderToStaticMarkup(await ExplorePage({ searchParams: Promise.resolve(query) }));

beforeEach(() => {
  browse.mockReset(); // braces: a returned function would run as a cleanup
});

describe("explore when the facet budget is spent", () => {
  it("asks for facets", async () => {
    browse.mockResolvedValue(result);
    await open({});
    expect(browse.mock.calls[0][0]).toMatchObject({ facets: true });
  });

  it("retries once without facets or map and still lists the records, with a note", async () => {
    browse.mockRejectedValueOnce(new CatalogUnavailableError("busy", 429)).mockResolvedValueOnce(result);
    const html = await open({ view: "map" });
    expect(browse).toHaveBeenCalledTimes(2);
    expect(browse.mock.calls[1][0]).toMatchObject({ facets: false, map: false, pageSize: 24 });
    expect(html).toContain("Test Temple");
    expect(html).toContain("Filters and the map are busy");
    expect(html).not.toContain('role="alert"');
  });

  it("does the same when the catalog is too busy for facets", async () => {
    browse.mockRejectedValueOnce(new CatalogUnavailableError("busy", 503)).mockResolvedValueOnce(result);
    const html = await open({});
    expect(browse.mock.calls[1][0]).toMatchObject({ facets: false, map: false });
    expect(html).toContain("Test Temple");
  });

  it("says unavailable when the retry fails too", async () => {
    browse.mockImplementation(async () => {
      throw new CatalogUnavailableError("busy", 429);
    });
    const html = await open({});
    expect(browse).toHaveBeenCalledTimes(2);
    expect(html).toContain('role="alert"');
  });
});
