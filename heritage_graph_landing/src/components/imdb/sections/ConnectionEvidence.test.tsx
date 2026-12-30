// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import type { ApiRelation } from "@/lib/catalog-api";
import { toRelation } from "@/lib/catalog-mapping";

import { Connections } from "./Connections";

const api = (over: Partial<ApiRelation> = {}): ApiRelation => ({
  predicate: "dedicated_to",
  label: "Dedicated to",
  direction: "out",
  source_citation: "",
  target: {
    id: "hg-deity-1",
    wikidata_id: null,
    name: "Test Deity",
    category: "deities",
    class_label: "Deity",
    image: null,
    linkable: true,
  },
  ...over,
});

const show = (over: Partial<ApiRelation> = {}) => render(<Connections relations={[toRelation(api(over))]} />);

afterEach(cleanup);

describe("a connection's evidence", () => {
  it("is offered beside the card, naming the record, and opens to the citation and source", async () => {
    show({
      source_citation: "Test page 4",
      evidence: {
        confidence: "uncertain",
        source: { name: "Test Survey Book", citation: "Test citation", url: "https://example.org/book", removed: false },
      },
    });
    const summary = screen.getByText("Uncertain").closest("summary")!;
    expect(summary.textContent).toContain("Evidence for Test Deity");
    // Not inside the card link: a disclosure in a link cannot be used.
    expect(summary.closest("a")).toBeNull();
    const details = summary.closest("details")!;
    expect(details.open).toBe(false);
    await userEvent.click(summary);
    expect(details.open).toBe(true);
    expect(details.textContent).toContain("Test page 4");
    expect(details.textContent).toContain("Test citation");
    expect(screen.getByRole("link", { name: "Test Survey Book" }).getAttribute("href")).toBe("https://example.org/book");
  });

  it("never links a source address that is not a web address, or a removed source", () => {
    show({
      evidence: { confidence: "likely", source: { name: "Test Bad", citation: "", url: "javascript:alert(1)", removed: false } },
    });
    expect(screen.queryByRole("link", { name: "Test Bad" })).toBeNull();
    cleanup();
    show({
      evidence: { confidence: "likely", source: { name: "Test Gone", citation: "", url: "", removed: true } },
    });
    expect(screen.getByText(/Source removed/)).toBeTruthy();
  });

  it("is absent when the data holds nothing", () => {
    const { container } = show();
    expect(container.querySelector("details")).toBeNull();
  });
});

describe("the wording of a source", () => {
  it("leads with a plain line and keeps the exact citation below, smaller", () => {
    const { container } = show({
      source_citation: "Test page 4",
      evidence: {
        confidence: "likely",
        source: { name: "Test Survey", citation: "Test citation", url: "", removed: false },
      },
    });
    const lines = [...container.querySelectorAll("details p")];
    expect(lines[0].textContent).toBe("Stated in Test Survey");
    expect(lines[1].textContent).toContain("Test page 4");
    expect(lines[1].className).toContain("text-xs");
  });
});
