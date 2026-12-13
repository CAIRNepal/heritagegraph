import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { RecordSidebar } from "@/components/imdb/RecordSidebar";
import type { HeritageRecord } from "@/lib/heritage-record";

const base = {
  slug: "Q1",
  name: "Test Temple",
  media: [],
  summary: "",
  relations: [],
  citations: [],
  paragraphs: [],
} as unknown as HeritageRecord;

describe("RecordSidebar external links", () => {
  it("links the DBpedia resource and the Wikipedia article when the record has them", () => {
    const html = renderToStaticMarkup(
      <RecordSidebar
        record={{
          ...base,
          dbpediaUrl: "http://dbpedia.org/resource/Pashupatinath_Temple",
          wikipediaUrl: "https://en.wikipedia.org/wiki/Pashupatinath_Temple",
        }}
      />,
    );
    expect(html).toContain('href="http://dbpedia.org/resource/Pashupatinath_Temple"');
    expect(html).toContain('href="https://en.wikipedia.org/wiki/Pashupatinath_Temple"');
    expect(html).toContain("Pashupatinath Temple");
  });

  it("shows neither row for an unlinked record", () => {
    const html = renderToStaticMarkup(<RecordSidebar record={base} />);
    expect(html).not.toContain("DBpedia");
    expect(html).not.toContain("Wikipedia");
  });
});
