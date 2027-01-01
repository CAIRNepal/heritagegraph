import { describe, expect, it } from "vitest";

import { convertBsDate, parseRoughDate } from "../dates";
import { byDistance, coarsePosition, composeBookCitation, gapField, recordAction, sheetQuestions } from "../logic";
import { itemsFor, sendItem, type OfflineItem, type OfflineStore } from "../offline-queue";

describe("rough dates", () => {
  it.each([
    ["1934", "1934"],
    ["around 1850", "1850~"],
    ["About 1850 AD.", "1850~"],
    ["before 1934", "../1934"],
    ["after 1900", "1900/.."],
    ["between 1850 and 1860", "1850/1860"],
    ["1850-1860", "1850/1860"],
    ["the 1850s", "185X"],
    ["19th century", "18XX"],
    ["probably 1720", "1720?"],
    ["1990 BS", "1933/1934"],
    ["around 1990 B.S.", "1933~/1934~"],
    ["before 1990 bs", "../1934"],
  ])("reads %s", (text, edtf) => {
    expect(parseRoughDate(text, 2027)?.edtf).toBe(edtf);
  });

  it.each([
    "", "long ago", "in my grandfather's time", "1800s", "late 19th century", "85", "1934-05",
    "around 3000", "1860 to 1850", "1990s BS", "1990 BS to 1940 AD",
  ])("does not guess at %s", (text) => {
    expect(parseRoughDate(text, 2027)).toBeNull();
  });
});

describe("Bikram Sambat entry", () => {
  it("converts a day, a month and a year", () => {
    expect(convertBsDate(2081, 1, 1)?.edtf).toBe("2024-04-13");
    expect(convertBsDate(2081, 1)?.edtf).toBe("2024-04-13/2024-05-13");
    expect(convertBsDate(2081)?.edtf).toBe("2024/2025");
    expect(convertBsDate(2081, 1, 1)?.written).toBe("1 Baishakh 2081 BS");
  });
  it("keeps to the year outside the converter's range", () => {
    expect(convertBsDate(1906, 2, 4)).toMatchObject({ edtf: "1849/1850", monthIgnored: true });
  });
  it("refuses a day the month does not have", () => {
    expect(convertBsDate(2081, 1, 32)).toBeNull();
    expect(convertBsDate(2081, 0, 4)).toBeNull();
    expect(convertBsDate(20)).toBeNull();
  });
});

describe("record actions", () => {
  const access = { kind: "structure", pk: 7, name: "x", can_edit: false, entity_id: null };
  it("edits only your own, suggests through a review entry, else reads", () => {
    expect(recordAction({ ...access, can_edit: true }, "date").href).toBe("/contribute/structure?id=7&intent=date");
    expect(recordAction({ ...access, entity_id: "abc" }, "date").mode).toBe("suggest");
    expect(recordAction(access).href).toBe("/knowledge/structure/view/7");
  });
  it("names no gap a kind cannot have", () => {
    expect(gapField("date", "deity")).toBeNull();
    expect(gapField("place", "guthi")).toBe("location");
    expect(gapField("date", "manuscript")).toBe("creation_date");
    expect(gapField("place", "location")).toBe("point");
  });
});

describe("nearby", () => {
  it("sends a rounded position and sorts from the exact one", () => {
    expect(coarsePosition({ lat: 27.6712, lng: 85.3249 })).toEqual({ lat: 27.7, lng: 85.3 });
    const out = byDistance({ lat: 27.67, lng: 85.32 }, [{ lat: 27.7, lng: 85.32 }, { lat: 27.671, lng: 85.32 }]);
    expect(out[0].lat).toBe(27.671);
    expect(out[1].km).toBeCloseTo(3.3, 0);
  });
});

describe("question sheet and citation", () => {
  it("puts unanswered fields first and skips system ones", () => {
    const fields = ["name", "status", "date", "point"].map((key) => ({ key, label: key, type: "text" }));
    const out = sheetQuestions(fields, { name: "Jatra", date: "" });
    expect(out.map((q) => [q.field.key, q.missing])).toEqual([["date", true], ["name", false]]);
  });
  it("composes only what was given", () => {
    const base = { title: "Nepal Mandala", author: "Mary Slusser", year: "1982", page: "45" };
    expect(composeBookCitation(base)).toBe("Mary Slusser (1982). Nepal Mandala, p. 45.");
    expect(composeBookCitation({ ...base, author: "", page: "pp. 45-47" })).toBe("Nepal Mandala, 1982, pp. 45-47.");
    expect(composeBookCitation({ ...base, title: " " })).toBe("");
  });
});

describe("offline queue", () => {
  const item = (id: string, owner: string): OfflineItem => ({
    id, owner, title: id, note: "", photo: null, photoName: "", createdAt: 1,
  });
  function memory(seed: OfflineItem[]): OfflineStore {
    const rows = new Map(seed.map((i) => [i.id, i]));
    return {
      all: async () => [...rows.values()],
      put: async (i) => void rows.set(i.id, i),
      remove: async (id) => void rows.delete(id),
    };
  }
  it("never shows or sends another account's notes", async () => {
    const store = memory([item("a", "me"), item("b", "them")]);
    const { mine, others } = await itemsFor(store, "me");
    expect(mine.map((i) => i.id)).toEqual(["a"]);
    expect(others).toBe(1);
    let calls = 0;
    expect(await sendItem(store, "me", item("b", "them"), async () => void calls++)).toBe(false);
    expect(calls).toBe(0);
  });
  it("keeps a note until the server confirms it", async () => {
    const store = memory([item("a", "me")]);
    const failed = await sendItem(store, "me", item("a", "me"), async () => {
      throw new Error("offline");
    });
    expect(failed).toBe(false);
    expect((await store.all())[0].error).toBe("offline");
    expect(await sendItem(store, "me", item("a", "me"), async () => undefined)).toBe(true);
    expect(await store.all()).toEqual([]);
  });
});
