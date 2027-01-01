import { describe, expect, it } from "vitest";

import { buildClaims, rankReasons, readableValue, type TriageBreakdown } from "../review-data";
import { queueApiQuery, queueHref, readQueueView, recordHref } from "../review-queue-params";

const breakdown = (over: Partial<TriageBreakdown> = {}): TriageBreakdown => ({
  age_norm: 0.5,
  flags_norm: 0.1,
  conflict_boost: 1,
  source_penalty: 1,
  weights: { w_age: 2.5, w_flags: 1.5, w_conflict: 3, w_source: 1 },
  days_in_review: 15,
  unresolved_flag_count: 1,
  has_contradiction: true,
  worst_source_type: null,
  ...over,
});

describe("rankReasons", () => {
  it("puts the biggest share first and leaves out what adds nothing", () => {
    expect(rankReasons(breakdown()).map((r) => [r.key, r.points])).toEqual([
      ["conflict", 3000],
      ["wait", 1250],
      ["sourceUnknown", 1000],
      ["flags", 150],
    ]);
    expect(rankReasons(breakdown({ conflict_boost: 0, flags_norm: 0, age_norm: 0, source_penalty: 0 }))).toEqual([]);
  });

  it("tells a missing source from an unranked one", () => {
    expect(rankReasons(breakdown(), false).some((r) => r.key === "noSource")).toBe(true);
    expect(rankReasons(breakdown({ worst_source_type: "web" })).find((r) => r.tier)?.key).toBe("sourceTier");
  });
});

describe("buildClaims", () => {
  const cls = {
    fields: [{ key: "kind", label: "Kind", type: "select", options: [{ value: "a", label: "Type A" }] }],
  } as unknown as Parameters<typeof buildClaims>[2];

  it("shows labels and readable values, never bookkeeping or JSON", () => {
    const { claims, emptyCount } = buildClaims(
      {
        id: 3,
        _cidoc_model: "Deity",
        status: "pending_review",
        name: "Indra",
        source_citation: "Slusser",
        kind: "a",
        labels: { en: "Indra", ne: "" },
        field_sources: { labels: "Wikidata Q1" },
        note: "",
      },
      null,
      cls,
    );
    expect(claims.map((c) => [c.label, c.value, c.source])).toEqual([
      ["Kind", "Type A", undefined],
      ["Labels", "En: Indra", "Wikidata Q1"],
    ]);
    expect(emptyCount).toBe(1);
    expect(readableValue([{ a_b: 1 }, "x"])).toBe("A b: 1, x");
  });

  it("marks what a revision changes, adds and removes", () => {
    const { claims } = buildClaims(
      { name: "New", note: "same", era: "", place: "Patan" },
      { name: "Old", note: "same", era: "Malla", place: "" },
    );
    expect(claims.map((c) => [c.key, c.value, c.was, c.changed])).toEqual([
      ["name", "New", "Old", true],
      ["note", "same", undefined, false],
      ["era", "", "Malla", true],
      ["place", "Patan", undefined, true],
    ]);
  });
});

describe("queue links", () => {
  const view = readQueueView(new URLSearchParams("queue_type=flagged&search= indra &sort=oldest&page=3"));

  it("carries the filters to the record and back to the record's page", () => {
    expect(queueApiQuery(view).toString()).toBe("ordering=created_at&queue_type=flagged&search=indra");
    expect(recordHref("r", view)).toBe("/curation/review/r?queue_type=flagged&sort=oldest&search=indra");
    expect(queueHref(view, "r", 41)).toBe("/review?queue_type=flagged&sort=oldest&search=indra&page=3&record=r");
  });

  it("falls back to the default view when the address is wrong", () => {
    const wrong = readQueueView(new URLSearchParams("queue_type=nope&sort=x&page=-2"));
    expect(wrong).toEqual({ queue: "all", sort: "priority", search: "", page: 1 });
    expect(queueHref(wrong)).toBe("/review");
  });
});
