import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { apiRecord } from "@/test/fixtures";
import { toRecord } from "@/lib/catalog-mapping";

import { SourcesSection } from "./SourcesSection";

const source = (over = {}) => ({
  ...apiRecord().sources[0],
  ...over,
});

const render = (sources: ReturnType<typeof source>[], extra = {}) =>
  renderToStaticMarkup(<SourcesSection record={toRecord(apiRecord({ sources, ...extra }))} />);

describe("SourcesSection", () => {
  it("lists a live source with its citation, details and a link that opens in a new tab", () => {
    const html = render([source({ author: "A. Author", year: "1990", url: "https://example.org/s" })]);
    expect(html).toContain("Wikidata");
    expect(html).toContain("A. Author");
    expect(html).toContain('href="https://example.org/s"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("data-removed");
  });

  it("says a source has been removed, why, and keeps what it cited", () => {
    const html = render([
      source({
        status: "removed",
        removed_at: "2026-03-05T00:00:00Z",
        removal_reason: "Withdrawn by the publisher.",
        url: "",
      }),
    ]);
    expect(html).toContain("data-removed");
    expect(html).toContain("This source has been removed on 5 March 2026");
    expect(html).toContain("Withdrawn by the publisher.");
    expect(html).toContain("Wikidata Q380384");
    expect(html).not.toContain("Open the source");
  });

  it("warns when every cited source has been removed", () => {
    const html = render([source({ status: "removed", removed_at: "2026-03-05T00:00:00Z" })]);
    expect(html).toContain("Every source this record cited has been removed");
  });

  it("says so when a record has no recorded source, instead of showing nothing", () => {
    expect(render([])).toContain("No source has been recorded");
  });

  it("shows where single fields came from", () => {
    const html = render([source()], { field_provenance: { labels: "Wikidata Q1, retrieved 2026-01-01" } });
    expect(html).toContain("Names and labels");
    expect(html).toContain("Wikidata Q1, retrieved 2026-01-01");
  });
});
