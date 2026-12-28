import { beforeEach, describe, expect, it, vi } from "vitest";

import { mergedPage, type ProfileRow } from "../profile-lists";
import { clearTrail, readTrail, saveTrail, type ReturnTrail } from "../return-trail";

const day = (n: number, id: string): ProfileRow => ({
  activity_id: id,
  created_at: new Date(Date.UTC(2026, 0, 1) - n * 86_400_000).toISOString(),
});
const feed = (rows: ProfileRow[]) =>
  vi.fn(async (limit: number, offset: number) => ({
    count: rows.length,
    results: rows.slice(offset, offset + Math.min(limit, 100)),
  }));

describe("mergedPage", () => {
  it("walks every row of both feeds once, newest first", async () => {
    const records = feed(Array.from({ length: 130 }, (_, i) => day(i * 2, `r${i}`)));
    const datasets = feed(Array.from({ length: 7 }, (_, i) => day(i * 30 + 1, `d${i}`)));
    const seen: ProfileRow[] = [];
    for (let offset = 0; offset < 137; offset += 10) {
      const page = await mergedPage(records, datasets, 10, offset);
      expect(page.count).toBe(137);
      seen.push(...page.results);
    }
    expect(new Set(seen.map((r) => r.activity_id)).size).toBe(137);
    const dates = seen.map((r) => r.created_at);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it("asks for one plain page when there is no dataset history", async () => {
    const records = feed(Array.from({ length: 50 }, (_, i) => day(i, `r${i}`)));
    const page = await mergedPage(records, feed([]), 10, 30);
    expect(page.results[0].activity_id).toBe("r30");
    expect(records).toHaveBeenCalledTimes(1);
  });

  it("still lists records when dataset history cannot be read", async () => {
    const page = await mergedPage(feed([day(1, "r")]), () => Promise.reject(new Error("403")), 10, 0);
    expect(page.count).toBe(1);
  });
});

describe("return trail", () => {
  const trail: ReturnTrail = { href: "/users/abc?tab=reviews&page=2", name: "Asha", tab: "reviews", recordId: "r1", rowKey: "7" };
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
  });

  it("round-trips and clears", () => {
    saveTrail(trail);
    expect(readTrail()).toEqual(trail);
    clearTrail();
    expect(readTrail()).toBeNull();
  });

  it("ignores anything that does not lead back to a profile", () => {
    for (const href of ["//evil.example/users/", "https://evil.example", "javascript:alert(1)", "/review"]) {
      saveTrail({ ...trail, href });
      expect(readTrail()).toBeNull();
    }
  });
});
