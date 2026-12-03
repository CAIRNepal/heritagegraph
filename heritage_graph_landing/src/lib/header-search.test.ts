import { describe, expect, it } from "vitest";

import { dummyRecordSource } from "@/data/dummy-record-source";

import {
  SEARCH_SCOPES,
  isTypingTarget,
  scopeCategory,
  searchKeyAction,
  toSuggestions,
  trapTabTarget,
} from "./header-search";

describe("scopes", () => {
  it("offers All plus the six categories", () => {
    expect(SEARCH_SCOPES.map((s) => s.label)).toEqual([
      "All",
      "Monuments",
      "Festivals",
      "Deities",
      "People",
      "Guthis",
      "Rituals",
    ]);
  });
  it("maps all to no category filter", () => {
    expect(scopeCategory("all")).toBeUndefined();
    expect(scopeCategory("festivals")).toBe("festivals");
  });
});

describe("toSuggestions", () => {
  it("emphasises the English name by default and the Nepali name on request", async () => {
    const [rec] = await dummyRecordSource.search("pashupatinath", { limit: 1 });
    const en = toSuggestions([rec], "en")[0];
    expect(en.primary).toBe("Pashupatinath Temple");
    expect(en.secondary).toContain("पशुपतिनाथ मन्दिर");
    const ne = toSuggestions([rec], "ne")[0];
    expect(ne.primary).toBe("पशुपतिनाथ मन्दिर");
    expect(ne.secondary).toContain("Pashupatinath Temple");
  });
  it("carries type, period and the record href", async () => {
    const [rec] = await dummyRecordSource.search("indra jatra", { limit: 1 });
    const s = toSuggestions([rec], "en")[0];
    expect(s.type).toBe("Festivals");
    expect(s.period).toBe(rec.period);
    expect(s.href).toBe(`/heritage/${rec.slug}`);
  });
  it("respects source scope, min chars and diacritics end to end", async () => {
    expect(await dummyRecordSource.search("p")).toEqual([]);
    const folded = await dummyRecordSource.search("PASHUPATINATH");
    expect(folded.length).toBeGreaterThan(0);
    const scoped = await dummyRecordSource.search("pashupati", { category: "festivals" });
    expect(scoped.every((r) => r.category === "festivals")).toBe(true);
  });
});

describe("searchKeyAction", () => {
  it("moves with arrows, wrapping, and starts from the ends", () => {
    expect(searchKeyAction("ArrowDown", { active: -1, count: 3 })).toEqual({ type: "move", index: 0 });
    expect(searchKeyAction("ArrowDown", { active: 2, count: 3 })).toEqual({ type: "move", index: 0 });
    expect(searchKeyAction("ArrowUp", { active: -1, count: 3 })).toEqual({ type: "move", index: 2 });
    expect(searchKeyAction("ArrowUp", { active: 0, count: 3 })).toEqual({ type: "move", index: 2 });
  });
  it("selects the active option on Enter, else submits the query", () => {
    expect(searchKeyAction("Enter", { active: 1, count: 3 })).toEqual({ type: "select", index: 1 });
    expect(searchKeyAction("Enter", { active: -1, count: 3 })).toEqual({ type: "submit" });
    expect(searchKeyAction("Enter", { active: -1, count: 0 })).toEqual({ type: "submit" });
  });
  it("closes on Escape and ignores arrows with no options and other keys", () => {
    expect(searchKeyAction("Escape", { active: 0, count: 3 })).toEqual({ type: "close" });
    expect(searchKeyAction("ArrowDown", { active: -1, count: 0 })).toBeNull();
    expect(searchKeyAction("a", { active: 0, count: 3 })).toBeNull();
  });
});

describe("isTypingTarget", () => {
  it("is true for inputs, textareas, selects and contenteditable", () => {
    for (const tag of ["input", "textarea", "select"]) {
      expect(isTypingTarget({ tagName: tag.toUpperCase() })).toBe(true);
    }
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
});

describe("trapTabTarget", () => {
  it("wraps focus at both ends and leaves the middle alone", () => {
    expect(trapTabTarget({ index: 2, count: 3, shift: false })).toBe(0);
    expect(trapTabTarget({ index: 0, count: 3, shift: true })).toBe(2);
    expect(trapTabTarget({ index: 1, count: 3, shift: false })).toBeNull();
    expect(trapTabTarget({ index: -1, count: 3, shift: false })).toBe(0);
    expect(trapTabTarget({ index: -1, count: 0, shift: false })).toBeNull();
  });
});
