import { beforeEach, describe, expect, it, vi } from "vitest";

import { CatalogNotFoundError, CatalogUnavailableError } from "@/lib/catalog-api";
import { apiCard, apiRecord } from "@/test/fixtures";

const fetchCatalogRecord = vi.fn();
const fetchCatalogList = vi.fn();
const fetchCatalogSuggest = vi.fn();
vi.mock("@/lib/catalog-api", async (orig) => ({
  ...(await orig<typeof import("@/lib/catalog-api")>()),
  fetchCatalogRecord: (...a: unknown[]) => fetchCatalogRecord(...a),
  fetchCatalogList: (...a: unknown[]) => fetchCatalogList(...a),
  fetchCatalogSuggest: (...a: unknown[]) => fetchCatalogSuggest(...a),
}));

import { apiRecordSource } from "./api-record-source";

const list = (results = [apiCard()], extra = {}) => ({
  q: "",
  category: "",
  counts: { monuments: 223, festivals: 20 },
  total: results.length,
  page: 1,
  page_size: 24,
  total_pages: 1,
  results,
  ...extra,
});

beforeEach(() => {
  fetchCatalogRecord.mockReset();
  fetchCatalogList.mockReset();
  fetchCatalogSuggest.mockReset();
});

describe("get", () => {
  it("returns the mapped record", async () => {
    fetchCatalogRecord.mockResolvedValue(apiRecord());
    expect((await apiRecordSource.get("Q380384"))?.name).toBe("Pashupatinath Temple");
  });

  it("returns undefined only for a true 404", async () => {
    fetchCatalogRecord.mockRejectedValue(new CatalogNotFoundError("Q1"));
    expect(await apiRecordSource.get("Q1")).toBeUndefined();
  });

  it("rethrows an outage so the page can show an error, not a false not-found", async () => {
    fetchCatalogRecord.mockRejectedValue(new CatalogUnavailableError("down"));
    await expect(apiRecordSource.get("Q1")).rejects.toBeInstanceOf(CatalogUnavailableError);
  });

  it("never sends a malformed id to the backend", async () => {
    for (const id of ["pashupatinath-temple", "../etc", "q380384", "Q0", ""]) {
      expect(await apiRecordSource.get(id)).toBeUndefined();
    }
    expect(fetchCatalogRecord).not.toHaveBeenCalled();
  });
});

describe("search", () => {
  it("returns nothing, without a request, for fewer than two characters", async () => {
    expect(await apiRecordSource.search(" p ")).toEqual([]);
    expect(fetchCatalogSuggest).not.toHaveBeenCalled();
  });

  it("uses the dedicated suggest endpoint with the trimmed query, category and limit", async () => {
    fetchCatalogSuggest.mockResolvedValue({ results: [apiCard()] });
    await apiRecordSource.search(" pashu ", { category: "monuments", limit: 4 });
    expect(fetchCatalogSuggest).toHaveBeenCalledWith({ q: "pashu", category: "monuments", limit: 4 });
    expect(fetchCatalogList).not.toHaveBeenCalled();
  });
});

describe("list and browse", () => {
  it("lists cards, optionally only those with an image", async () => {
    fetchCatalogList.mockResolvedValue(list());
    const cards = await apiRecordSource.list({ category: "festivals", limit: 5, withImage: true });
    expect(cards[0].slug).toBe("Q380384");
    expect(fetchCatalogList).toHaveBeenCalledWith({ category: "festivals", hasImage: true, pageSize: 5 });
  });

  it("browse reports totals and a count for every category, zero when absent", async () => {
    fetchCatalogList.mockResolvedValue(list([apiCard()], { total: 243, total_pages: 11, page: 2 }));
    const r = await apiRecordSource.browse({ q: "temple", page: 2 });
    expect(r).toMatchObject({ total: 243, totalPages: 11, page: 2 });
    expect(r.counts).toEqual({ monuments: 223, festivals: 20, deities: 0, persons: 0, guthis: 0, rituals: 0, places: 0, traditions: 0, iconography: 0, events: 0, objects: 0, manuscripts: 0, documents: 0 });
  });
});

describe("cards", () => {
  it("drops invalid and unknown ids and duplicates, and survives a failing lookup", async () => {
    fetchCatalogRecord.mockImplementation(async (id: string) => {
      if (id === "Q404") throw new CatalogNotFoundError(id);
      return apiRecord({ id, name: id });
    });
    const out = await apiRecordSource.cards(["Q1", "Q1", "Q404", "stale-slug", "hg-person-7"]);
    expect(out.map((c) => c.slug)).toEqual(["Q1", "hg-person-7"]);
    expect(fetchCatalogRecord).toHaveBeenCalledTimes(3);
  });

  it("caps how many lookups one call can cause", async () => {
    fetchCatalogRecord.mockImplementation(async (id: string) => apiRecord({ id }));
    const ids = Array.from({ length: 40 }, (_, i) => `Q${i + 1}`);
    expect(await apiRecordSource.cards(ids)).toHaveLength(12);
  });
});

describe("browse facets", () => {
  it("asks for facets only when the caller does", async () => {
    fetchCatalogList.mockResolvedValue(list());
    await apiRecordSource.browse({ pageSize: 1 });
    expect(fetchCatalogList.mock.calls[0][0].facets).toBeFalsy();
  });

  it("asks for facets, passes the filters and maps the counts", async () => {
    fetchCatalogList.mockResolvedValue(
      list([apiCard()], {
        facets: {
          kind: [{ kind: "structure", count: 3 }],
          place: [{ place: "Kathmandu", count: 3 }],
          type: [{ type: "temple", count: 2 }],
          period: [
            { period: "before-1000", count: 0 },
            { period: "1500-1768", count: 2 },
          ],
        },
      }),
    );
    const r = await apiRecordSource.browse({ q: "temple", place: "Kathmandu", period: "1500-1768", facets: true });
    expect(fetchCatalogList).toHaveBeenCalledWith(
      expect.objectContaining({ place: "Kathmandu", period: "1500-1768", facets: true }),
    );
    expect(r.facets.place).toEqual([{ value: "Kathmandu", count: 3 }]);
    expect(r.facets.type).toEqual([{ value: "temple", count: 2 }]);
    // empty buckets are dropped: they would be dead links
    expect(r.facets.period).toEqual([{ value: "1500-1768", count: 2 }]);
  });

  it("returns empty facets when the backend sends none", async () => {
    fetchCatalogList.mockResolvedValue(list([apiCard()]));
    expect((await apiRecordSource.browse()).facets).toEqual({ place: [], type: [], period: [] });
  });
});
