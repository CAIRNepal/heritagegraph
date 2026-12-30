import { describe, expect, it } from "vitest";

import { toRecord } from "@/lib/catalog-mapping";
import { formatCitation } from "@/lib/cite";
import { footerColumns } from "@/lib/footer-links";
import { offeredCategories } from "@/lib/heritage-record";
import { recordJsonLd } from "@/lib/json-ld";
import { buildPageLayout } from "@/lib/page-layout";
import { holdings } from "@/lib/record-insights";
import { cardSummary, itemEntry, itemNotes } from "@/lib/record-kinds";
import { apiDocument, apiManuscript, apiObject } from "@/test/item-fixtures";

const ITEMS = ["objects", "manuscripts", "documents"] as const;

describe("the three item kinds", () => {
  it("are offered only once they hold a record", () => {
    for (const category of ITEMS) {
      expect(offeredCategories({})).not.toContain(category);
      expect(offeredCategories({ [category]: 1 })).toContain(category);
    }
    const links = footerColumns([...ITEMS]).flatMap((c) => c.links.map((l) => l.href));
    for (const category of ITEMS) expect(links).toContain(`/explore?category=${category}`);
  });

  it("reads a manuscript as a catalogue entry, in its own order", () => {
    const record = toRecord(apiManuscript());
    expect(record.period).toBe("1716");
    expect(record.item).toMatchObject({
      dateText: "NS 836",
      keeper: "Test Archive",
      reference: "T 12/34",
      recordUrl: "https://catalogue.example.org/T-12-34",
    });
    expect(record.item!.facts.map((f) => f.label)).toEqual([
      "Date", "Date as stated", "Script", "Language", "Material", "Folios", "Subject",
      "State", "Kept by", "Reel number",
    ]);
    // A manuscript is not "in" the country that keeps it.
    expect(buildPageLayout(record).sections.map((s) => s.title)).toEqual(["Quick facts", "Sources and provenance"]);
  });

  it("states no empty fact, repeats no date and joins an identifier to its scheme", () => {
    const entry = itemEntry("documents", {
      facts: [
        { label: "Date", value: "2004" },
        { label: "Publisher", value: "  " },
        { label: "Identifier scheme", value: "DOI" },
        { label: "Identifier", value: "10.0000/test" },
        { label: "Something new", value: "kept" },
      ],
    });
    expect(entry.facts.map((f) => [f.label, f.value])).toEqual([
      ["Date", "2004"],
      ["Identifier", "DOI 10.0000/test"],
      ["Something new", "kept"],
    ]);
  });

  it("uses the source's words as the date when none could be read", () => {
    const record = toRecord(apiObject({ facts: [{ label: "Date", value: "reign of a test king" }] }));
    expect(record.period).toBe("reign of a test king");
    expect(record.item!.facts.map((f) => f.label)).toEqual(["Date as stated"]);
  });

  it("words an uncertain year", () => {
    expect(itemEntry("objects", { facts: [{ label: "Years", value: "17XX to 185X" }] }).date).toBe("1700s to 1850s");
  });

  it("links only to web addresses", () => {
    const page = (value: string) => itemEntry("objects", { facts: [{ label: "Record page", value }] });
    expect(page("javascript:alert(1)").recordUrl).toBeUndefined();
    expect(page("https://m.example.org/1")).toMatchObject({ recordUrl: "https://m.example.org/1", facts: [] });
  });

  it("counts what each kind holds", () => {
    const held = (r: ReturnType<typeof toRecord>) => holdings(r).filter((h) => h.detail).map((h) => h.key);
    expect(held(toRecord(apiManuscript()))).toEqual(["date", "script", "physical", "content", "keeper", "holder", "sources"]);
    expect(held(toRecord(apiObject()))).toEqual(["type", "material", "keeper", "sources"]);
    expect(held(toRecord(apiDocument()))).toEqual(["authors", "date", "publisher", "identifier", "access", "sources"]);
    expect(holdings(toRecord(apiObject())).map((h) => h.key)).not.toContain("nepali");
  });

  it("names the record's own licence in the structured data and the citation", () => {
    const record = toRecord(apiManuscript());
    const [entity] = recordJsonLd(record, "https://example.org") as Record<string, unknown>[];
    expect(entity).toMatchObject({
      "@type": "Manuscript",
      identifier: "T 12/34",
      license: "https://creativecommons.org/publicdomain/zero/1.0/",
    });
    const citation = formatCitation("apa", {
      title: record.name,
      publisher: "HeritageGraph",
      url: "https://example.org/heritage/hg-manuscript-7",
      year: 2026,
      accessed: new Date("2026-12-30"),
      licence: record.licence,
    });
    expect(citation).toContain("Data licence: CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/).");
  });

  it("falls back to the backend's licence line when a record names none", () => {
    const record = toRecord(apiObject());
    expect(record.licence).toBeUndefined();
    const [entity] = recordJsonLd(record, "https://example.org") as Record<string, unknown>[];
    expect(entity.license).toBe("https://creativecommons.org/licenses/by/4.0/");
  });
});

describe("an item's notes", () => {
  const facts = [{ label: "Material", value: "Palm leaf" }];

  it("drops a line that only repeats a fact", () => {
    expect(itemNotes("Colophon: iti\n\nMaterial, as catalogued: palm-leaf", facts)).toBe("Colophon: iti");
  });

  it("keeps a line that says more", () => {
    const note = "Material, as catalogued: Nepali palm leaf";
    expect(itemNotes(note, facts)).toBe(note);
  });
});

describe("an identifier under a scheme that is a phrase", () => {
  it("reads number first, and labels the shelf with the number alone", () => {
    const entry = itemEntry("documents", {
      facts: [
        { label: "Identifier scheme", value: "Number printed in the source" },
        { label: "Identifier", value: "X_1" },
      ],
    });
    expect(entry.facts[0].value).toBe("X_1 (number printed in the source)");
    expect(entry.reference).toBe("X_1");
  });
});

describe("cardSummary", () => {
  const note = "Place, as given by the museum: Nepal\n\nDate given by the museum: 1960 to 1969";

  it("leaves field lines off the card of an item or guthi, keeping prose", () => {
    expect(cardSummary("objects", note)).toBe("");
    expect(cardSummary("guthis", "Place: Kirtipur\n\nSome access is restricted.")).toBe("Some access is restricted.");
  });

  it("does not touch other categories", () => {
    expect(cardSummary("monuments", note)).toBe(note);
  });
});
