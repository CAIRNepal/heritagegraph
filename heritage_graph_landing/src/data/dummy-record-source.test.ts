import { describe, expect, it } from "vitest";

import { buildPageLayout } from "@/lib/page-layout";

import { dummyRecordSource as source } from "./dummy-record-source";

describe("dummy record source", () => {
  it("gets a record by slug and returns undefined for an unknown slug", async () => {
    expect((await source.get("pashupatinath-temple"))?.name).toBe("Pashupatinath Temple");
    expect(await source.get("nope")).toBeUndefined();
  });

  it("lists by category and respects limit", async () => {
    const festivals = await source.list({ category: "festivals" });
    expect(festivals.length).toBeGreaterThan(0);
    expect(festivals.every((r) => r.category === "festivals")).toBe(true);
    expect(await source.list({ limit: 2 })).toHaveLength(2);
  });

  it("covers all six categories", async () => {
    const categories = new Set((await source.list()).map((r) => r.category));
    expect([...categories].sort()).toEqual(
      ["deities", "festivals", "guthis", "monuments", "persons", "rituals"],
    );
  });

  it("searches by name ignoring case, with a two character minimum", async () => {
    expect((await source.search("PASHUPATI")).map((r) => r.slug)).toContain("pashupatinath-temple");
    expect(await source.search("p")).toEqual([]);
  });

  it("matches diacritics-free queries and the Nepali name", async () => {
    expect((await source.search("swayambhu")).length).toBeGreaterThan(0);
    expect((await source.search("पशुपति")).length).toBeGreaterThan(0);
  });

  it("narrows search by category scope", async () => {
    const hits = await source.search("pashupati", { category: "deities" });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((r) => r.category === "deities")).toBe(true);
  });

  it("resolves related records", async () => {
    const related = await source.related("pashupatinath-temple");
    expect(related.map((r) => r.slug)).toContain("maha-shivaratri");
    expect(related.map((r) => r.slug)).not.toContain("pashupatinath-temple");
  });

  it("has no ratings or ranks on any record", async () => {
    for (const r of await source.list()) {
      expect(Object.keys(r)).not.toContain("rating");
      expect(Object.keys(r)).not.toContain("rank");
      expect(Object.keys(r)).not.toContain("ratingCount");
    }
  });

  it("builds a layout for every record, with rights data on all media", async () => {
    for (const r of await source.list()) {
      const layout = buildPageLayout(r);
      expect(layout.sections[0].key).toBe("overview");
      for (const m of r.media) {
        expect(m.alt && m.credit && m.licence).toBeTruthy();
      }
      for (const slug of r.related) expect(await source.get(slug)).toBeDefined();
    }
  });
});
