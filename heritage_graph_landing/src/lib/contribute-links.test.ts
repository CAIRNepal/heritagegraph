import { describe, expect, it } from "vitest";

import { APP_URL } from "@/lib/config";
import { contributeHref, HOLDING_INTENT, parseRecordRef } from "@/lib/contribute-links";
import { holdings } from "@/lib/record-insights";

describe("contribute links", () => {
  it("opens the record's own edit form at the intent", () => {
    expect(contributeHref("hg-structure-761", "date")).toBe(`${APP_URL}/contribute/structure?id=761&intent=date`);
    expect(contributeHref("hg-ritual-4", "report")).toBe(`${APP_URL}/contribute/ritual?id=4&intent=report`);
  });

  it("starts a connection with the record as subject", () => {
    expect(contributeHref("hg-structure-761", "connect")).toBe(
      `${APP_URL}/contribute/relationship-proposal?subjectType=architecturalstructure&subjectId=761`,
    );
  });

  it("falls back to the general contribute page without a usable ref", () => {
    expect(contributeHref(undefined, "edit")).toBe(`${APP_URL}/contribute`);
    expect(contributeHref("Q380384", "edit")).toBe(`${APP_URL}/contribute`);
    expect(parseRecordRef("hg-unknownkind-3")).toBeNull();
  });

  it("maps every holding row to an intent", () => {
    const keys = holdings({
      media: [],
      summary: "",
      relations: [],
      citations: [],
    } as unknown as Parameters<typeof holdings>[0]).map((h) => h.key);
    for (const k of keys) expect(HOLDING_INTENT[k]).toBeDefined();
  });
});
