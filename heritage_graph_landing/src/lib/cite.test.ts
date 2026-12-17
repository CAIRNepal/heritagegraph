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

  it("names the record, credits the sources behind it and says when one was removed", () => {
    const rich: CitationSource = {
      ...source,
      identifier: "Q380384",
      basedOn: ["Wikidata", "Nepal Survey"],
      sourceRemoved: true,
    };
    const apa = formatCitation("apa", rich);
    expect(apa).toContain("[Record Q380384]");
    expect(apa).toContain("Data from: Wikidata; Nepal Survey.");
    expect(apa).toContain("has since been removed");
  });

  it("leaves the citation unchanged when there is nothing extra to say", () => {
    expect(formatCitation("apa", { ...source, basedOn: [] })).toBe(formatCitation("apa", source));
  });

  it("formats BibTeX with a stable key, the url and the access date", () => {
    const bib = formatCitation("bibtex", { ...source, identifier: "Q380384" });
    expect(bib).toContain("@misc{heritagegraph_Q380384,");
    expect(bib).toContain("title = {Kasthamandap}");
    expect(bib).toContain("\\url{https://heritagegraph.org/heritage/kasthamandap}");
    expect(bib).toContain("Accessed 2026-03-05.");
  });

  it("escapes braces in BibTeX values", () => {
    expect(formatCitation("bibtex", { ...source, title: "A {B}" })).toContain("A \\{B\\}");
  });

  describe("versions", () => {
    const cited: CitationSource = {
      ...source,
      identifier: "hg-monument-12",
      url: "https://heritagegraph.org/heritage/hg-monument-12/v/3",
      version: 3,
    };

    it("names the version next to the record in every style", () => {
      for (const style of ["apa", "mla", "chicago"] as const) {
        const text = formatCitation(style, cited);
        expect(text).toContain("[Record hg-monument-12, version 3]");
        expect(text).toContain("https://heritagegraph.org/heritage/hg-monument-12/v/3");
      }
    });

    it("gives each version its own BibTeX key and a version field", () => {
      const bib = formatCitation("bibtex", cited);
      expect(bib).toContain("@misc{heritagegraph_hg_monument_12_v3,");
      expect(bib).toContain("  version = {3},");
      expect(bib).toContain("Version 3.");
      expect(formatCitation("bibtex", { ...cited, version: 4 })).toContain("@misc{heritagegraph_hg_monument_12_v4,");
    });

    it("cites a version even without an identifier", () => {
      expect(formatCitation("apa", { ...source, version: 2 })).toContain("Kasthamandap [Version 2].");
    });

    it("is unchanged for records without version history", () => {
      expect(formatCitation("apa", { ...cited, version: undefined })).toContain("[Record hg-monument-12]");
      expect(formatCitation("bibtex", { ...cited, version: undefined })).not.toContain("version =");
    });
  });
});
