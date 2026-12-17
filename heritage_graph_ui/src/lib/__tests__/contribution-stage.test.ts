import { describe, expect, it } from "vitest";

import {
  KIND_ICON,
  asStage,
  needsAttention,
  progressSteps,
  stageMeta,
} from "@/lib/contribution-stage";
import enMessages from "../../../messages/en.json";

const STAGES = [
  "draft",
  "in_review",
  "needs_you",
  "processing",
  "published",
  "not_accepted",
  "superseded",
  "withdrawn",
  "unknown",
] as const;

describe("contribution stages", () => {
  it("gives every stage an icon and a tone", () => {
    for (const stage of STAGES) {
      const meta = stageMeta(stage);
      expect(meta.icon).toBeTruthy();
      expect(meta.tone).toBeTruthy();
    }
  });

  it("has copy for every stage in en.json", () => {
    const copy = (enMessages as Record<string, any>).myContributions.stages;
    for (const stage of STAGES) {
      expect(copy[stage]?.label, stage).toBeTruthy();
      expect(copy[stage]?.hint, stage).toBeTruthy();
    }
  });

  it("has an icon for every kind", () => {
    for (const kind of ["entity", "relationship", "dataset", "photo"] as const) {
      expect(KIND_ICON[kind]).toBeTruthy();
    }
  });

  it("never turns an unrecognised stage into pending", () => {
    expect(asStage("something_new")).toBe("unknown");
    expect(asStage(undefined)).toBe("unknown");
    expect(stageMeta(asStage("something_new")).tone).toBe("neutral");
    expect(progressSteps(asStage("something_new"))).toEqual([]);
  });

  it("shows the contributor where an in-review contribution is", () => {
    expect(progressSteps("in_review").map((s) => s.state)).toEqual([
      "done",
      "current",
      "upcoming",
    ]);
  });

  it("marks the review step as the contributor's when changes are requested", () => {
    expect(progressSteps("needs_you")[1].state).toBe("action");
    expect(needsAttention("needs_you")).toBe(true);
    expect(needsAttention("in_review")).toBe(false);
  });

  it("completes every step once published and stops at review when not accepted", () => {
    expect(progressSteps("published").every((s) => s.state === "done")).toBe(true);
    expect(progressSteps("not_accepted").map((s) => s.state)).toEqual([
      "done",
      "stopped",
      "upcoming",
    ]);
  });
});
