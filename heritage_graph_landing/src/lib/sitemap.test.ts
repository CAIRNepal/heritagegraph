import { afterEach, describe, expect, it, vi } from "vitest";

import { sitemapEntries, sitemapXml } from "@/lib/sitemap";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

afterEach(() => vi.unstubAllGlobals());

describe("sitemap", () => {
  it("follows the id list's cursor to its end", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("cursor=")
          ? json({ ids: [{ id: "hg-manuscript-2", category: "manuscripts" }], next_cursor: null })
          : json({ ids: [{ id: "Q1", category: "monuments" }], next_cursor: "structure:1" }),
      ),
    );
    const urls = (await sitemapEntries()).map((e) => e.url);
    expect(urls.filter((u) => u.includes("/heritage/")).map((u) => u.split("/heritage/")[1])).toEqual([
      "Q1",
      "hg-manuscript-2",
    ]);
  });

  it("walks the categories on a backend without the id list", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("record-ids")
          ? json({}, 404)
          : json({ results: url.includes("category=deities") ? [{ id: "hg-deity-1" }] : [], total_pages: 1 }),
      ),
    );
    expect((await sitemapEntries()).some((e) => e.url.endsWith("/heritage/hg-deity-1"))).toBe(true);
  });

  it("splits into an index once one file is too small", () => {
    const entries = Array.from({ length: 5 }, (_, i) => ({
      url: `https://x.test/${i}?a=1&b=2`,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    }));
    expect(sitemapXml(entries, 5)).toContain("a=1&amp;b=2");
    const index = sitemapXml(entries, 2);
    expect(index).toContain("<sitemapindex");
    expect(index.match(/<sitemap>/g)).toHaveLength(3);
    expect(index).toContain("/sitemaps/3.xml");
  });
});
