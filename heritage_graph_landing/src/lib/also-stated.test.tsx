import { describe, expect, it } from "vitest";

import { cardSummary, guthiNotes } from "@/lib/record-kinds";

describe("guthiNotes", () => {
  it("reads field lines as facts and leaves the prose", () => {
    const { prose, facts } = guthiNotes(["Duties: Worship\n\nSome access is restricted.", "Community: Testers"]);
    expect(prose).toEqual(["Some access is restricted."]);
    expect(facts).toEqual([
      { label: "Duties", value: "Worship" },
      { label: "Community", value: "Testers" },
    ]);
  });
});

describe("cardSummary", () => {
  it("leaves the book-licence note off a card, also when it is cut short", () => {
    const note = "Names are withheld. The licence stated is that of the book, not of the document.";
    expect(cardSummary("documents", note)).toBe("Names are withheld.");
    expect(cardSummary("documents", "The licence stated is that of the book, not o…")).toBe("");
  });
});
