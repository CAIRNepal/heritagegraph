import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchCatalogRelated } from "./catalog-api";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the related records read", () => {
  it("waits about two seconds and does not try again", async () => {
    const fetch = vi.fn(async () => ({ ok: false, status: 503 }));
    vi.stubGlobal("fetch", fetch);
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await expect(fetchCatalogRelated("hg-deity-1")).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(timeout).toHaveBeenCalledWith(2000);
  });
});
