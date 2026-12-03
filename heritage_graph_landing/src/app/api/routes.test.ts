import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeCard } from "@/test/fixtures";

const search = vi.fn();
const cards = vi.fn();
vi.mock("@/lib/record-source-instance", () => ({
  recordSource: { search: (...a: unknown[]) => search(...a), cards: (...a: unknown[]) => cards(...a) },
}));

import { GET as getCards } from "./cards/route";
import { GET as getHealth } from "./health/route";
import { GET as getSuggest } from "./suggest/route";

const req = (path: string) => new NextRequest(`http://localhost:3001${path}`);

beforeEach(() => {
  search.mockReset();
  cards.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("GET /api/suggest", () => {
  it("returns cards for a query, scoped to a valid category", async () => {
    search.mockResolvedValue([makeCard()]);
    const res = await getSuggest(req("/api/suggest?q=pashu&category=monuments"));
    expect(res.status).toBe(200);
    expect((await res.json()).results[0].slug).toBe("Q380384");
    expect(search).toHaveBeenCalledWith("pashu", { category: "monuments", limit: 6 });
    expect(res.headers.get("cache-control")).toContain("s-maxage");
  });

  it("rejects an unknown category and bounds the query length", async () => {
    expect((await getSuggest(req("/api/suggest?q=ab&category=admin"))).status).toBe(400);
    search.mockResolvedValue([]);
    await getSuggest(req(`/api/suggest?q=${"x".repeat(500)}`));
    expect(search.mock.calls[0][0]).toHaveLength(80);
  });

  it("answers 502 with a plain message, not the internal error, when the backend fails", async () => {
    search.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.5:8000"));
    const res = await getSuggest(req("/api/suggest?q=pashu"));
    expect(res.status).toBe(502);
    expect(JSON.stringify(await res.json())).not.toContain("10.0.0.5");
  });
});

describe("GET /api/cards", () => {
  it("returns cards for valid ids only, capped", async () => {
    cards.mockResolvedValue([makeCard()]);
    const ids = ["Q1", "stale-slug", "hg-person-4", ...Array.from({ length: 30 }, (_, i) => `Q${i + 10}`)];
    await getCards(req(`/api/cards?ids=${ids.join(",")}`));
    const passed = cards.mock.calls[0][0] as string[];
    expect(passed).not.toContain("stale-slug");
    expect(passed).toContain("hg-person-4");
    expect(passed).toHaveLength(12);
  });

  it("does not call the backend when there is nothing valid to look up", async () => {
    const res = await getCards(req("/api/cards?ids=old-slug,another"));
    expect((await res.json()).results).toEqual([]);
    expect(cards).not.toHaveBeenCalled();
  });

  it("answers 502 when the backend fails", async () => {
    cards.mockRejectedValue(new Error("boom"));
    expect((await getCards(req("/api/cards?ids=Q1"))).status).toBe(502);
  });
});

describe("GET /api/health", () => {
  it("reports liveness without touching the backend", async () => {
    const res = getHealth();
    expect(await res.json()).toEqual({ status: "ok" });
    expect(search).not.toHaveBeenCalled();
  });
});
