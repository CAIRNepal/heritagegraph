import { describe, expect, it } from "vitest";

import {
  displayFacts,
  latestRevisionData,
  proposalChanges,
  proposalFields,
  proposalValues,
  typedRecord,
} from "@/lib/knowledge/record-proposal";
import type { OntologyClass } from "@/lib/ontology";
import { entitySharePath, shareTarget } from "@/lib/share-links";

const ID = "71397ed0-949f-40af-9cd8-b66a4dea9c17";

const data = {
  id: 12,
  name: "Akash Bhairav",
  note: "aspect of Bhairava",
  status: "accepted",
  labels: { en: "Akash Bhairav" },
  source: "6cda4b49",
  source_citation: "Wikidata",
  _cidoc_model: "Deity",
  _cidoc_id: 12,
};
const record = {
  name: "Akash Bhairav",
  description: "",
  revisions: [
    { revision_number: 1, data: { ...data, note: "older" } },
    { revision_number: 2, data },
  ],
};
const deity = {
  key: "deity",
  fields: [
    { key: "note", label: "Note", type: "text", order: 2 },
    { key: "name", label: "Name", type: "text", order: 1 },
    { key: "epithet", label: "Epithet", type: "text", order: 3 },
    { key: "is_depicted_in", label: "Depicted in", type: "relation", order: 4 },
  ],
} as unknown as OntologyClass;

describe("record proposal", () => {
  it("builds on the newest revision, whatever order they come in", () => {
    expect(latestRevisionData(record).note).toBe("aspect of Bhairava");
    expect(typedRecord(record)).toEqual({ domain: "deity", pk: "12" });
    expect(typedRecord({ name: "x" })).toBeNull();
  });

  it("shows facts, not workflow keys, ids or nested data", () => {
    expect(displayFacts(record)).toEqual({ note: "aspect of Bhairava", source_citation: "Wikidata" });
  });

  it("offers only plain fields the record carries, plus its source", () => {
    const keys = proposalFields(deity, data, "Source").map((f) => f.key);
    expect(keys).toEqual(["name", "note", "source_citation"]);
  });

  it("sends only what changed", () => {
    const before = proposalValues(proposalFields(deity, data, "Source"), data);
    expect(proposalChanges(before, { ...before, name: " Akash Bhairav " })).toEqual({});
    expect(proposalChanges(before, { ...before, note: "new " })).toEqual({ note: "new" });
  });
});

describe("share links", () => {
  it("open the page people read the record on", () => {
    expect(entitySharePath(ID)).toBe(`/knowledge/entity/view/${ID}`);
  });

  it("encode the link and the name", () => {
    const url = `https://example.org${entitySharePath(ID)}`;
    expect(shareTarget("twitter", url, "A & B", "s")).toBe(
      `https://twitter.com/intent/tweet?text=A%20%26%20B&url=${encodeURIComponent(url)}`,
    );
    expect(shareTarget("email", url, "A & B", "s")).toContain(encodeURIComponent(url));
  });
});
