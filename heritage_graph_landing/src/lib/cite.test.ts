import { describe, expect, it } from "vitest";

import { formatCitation, type CitationSource } from "./cite";

const source: CitationSource = {
  title: "Kasthamandap",
  publisher: "HeritageGraph",
  url: "https://heritagegraph.org/heritage/kasthamandap",
  year: 2026,
  accessed: new Date(Date.UTC(2026, 2, 5)),
};

describe("formatCitation", () => {
  it("formats APA", () => {
    expect(formatCitation("apa", source)).toBe(
      "Kasthamandap. (2026). HeritageGraph. https://heritagegraph.org/heritage/kasthamandap",
    );
  });

  it("formats MLA with an access date", () => {
    expect(formatCitation("mla", source)).toBe(
      '"Kasthamandap." HeritageGraph, 2026, https://heritagegraph.org/heritage/kasthamandap. Accessed 5 Mar. 2026.',
    );
  });

  it("formats Chicago with an access date", () => {
    expect(formatCitation("chicago", source)).toBe(
      'HeritageGraph. "Kasthamandap." 2026. Accessed March 5, 2026. https://heritagegraph.org/heritage/kasthamandap.',
    );
  });
});
