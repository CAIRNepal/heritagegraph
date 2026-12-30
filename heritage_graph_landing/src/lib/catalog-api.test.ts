import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiRecord } from "@/test/fixtures";

import {
  CatalogNotFoundError,
  CatalogUnavailableError,
  fetchCatalogList,
  fetchCatalogRecord,
} from "./catalog-api";

const fetchMock = vi.fn();

function reply(status: number, body: unknown = {}) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("fetchCatalogRecord", () => {
  it("requests the record by id and returns the payload", async () => {
    fetchMock.mockReturnValueOnce(reply(200, apiRecord()));
    const rec = await fetchCatalogRecord("Q380384");
    expect(rec.name).toBe("Pashupatinath Temple");
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toMatch(/\/api\/v1\/cidoc\/public\/records\/Q380384\/$/);
  });

  it("maps 404 to a not-found error, without retrying", async () => {
    fetchMock.mockReturnValue(reply(404, { error: "Record not found." }));
    await expect(fetchCatalogRecord("Q1")).rejects.toBeInstanceOf(CatalogNotFoundError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a server error once, then reports the catalog as unavailable (never as not found)", async () => {
    fetchMock.mockReturnValue(reply(503));
    const err = await fetchCatalogRecord("Q1").catch((e) => e);
    expect(err).toBeInstanceOf(CatalogUnavailableError);
    expect(err).not.toBeInstanceOf(CatalogNotFoundError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not ask a full backend again at once", async () => {
    fetchMock.mockReturnValue(
      Promise.resolve(new Response("{}", { status: 503, headers: { "Retry-After": "5" } })),
    );
    await expect(fetchCatalogList({ facets: true })).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("recovers when the retry succeeds", async () => {
    fetchMock.mockReturnValueOnce(reply(502)).mockReturnValueOnce(reply(200, apiRecord()));
    await expect(fetchCatalogRecord("Q380384")).resolves.toMatchObject({ id: "Q380384" });
  });

  it("treats a network failure or timeout as unavailable", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(fetchCatalogRecord("Q1")).rejects.toBeInstanceOf(CatalogUnavailableError);
  });

  it("does not retry a client error other than 404", async () => {
    fetchMock.mockReturnValue(reply(400, { error: "bad" }));
    await expect(fetchCatalogRecord("Q1")).rejects.toBeInstanceOf(CatalogUnavailableError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("encodes the id so it cannot alter the path", async () => {
    fetchMock.mockReturnValueOnce(reply(404));
    await fetchCatalogRecord("../admin").catch(() => undefined);
    expect(String(fetchMock.mock.calls[0][0])).toContain("..%2Fadmin");
  });
});

describe("fetchCatalogList", () => {
  it("sends only the parameters that were set", async () => {
    fetchMock.mockReturnValueOnce(reply(200, { results: [] }));
    await fetchCatalogList({ category: "festivals", q: "indra", hasImage: true, page: 2, pageSize: 12 });
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      category: "festivals",
      q: "indra",
      has_image: "1",
      page: "2",
      page_size: "12",
    });
  });

  it("omits page 1 and unset parameters", async () => {
    fetchMock.mockReturnValueOnce(reply(200, { results: [] }));
    await fetchCatalogList({ page: 1 });
    expect(new URL(String(fetchMock.mock.calls[0][0])).search).toBe("");
  });
});
