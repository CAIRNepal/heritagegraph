import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { APP_URL } from "@/lib/config";
import { carouselKeyAction } from "@/lib/carousel";

import { Catalogue } from "./Catalogue";
import { ContextSection, HelpImprove } from "./ContextSection";
import { Reflections } from "./Reflections";
import { SensitivityNotes } from "./SensitivityNotes";

describe("carouselKeyAction", () => {
  it("maps arrow, home and end keys and ignores others", () => {
    expect(carouselKeyAction("ArrowRight")).toBe("next");
    expect(carouselKeyAction("ArrowLeft")).toBe("prev");
    expect(carouselKeyAction("Home")).toBe("first");
    expect(carouselKeyAction("End")).toBe("last");
    expect(carouselKeyAction("a")).toBeNull();
  });
});

describe("Reflections", () => {
  const html = renderToStaticMarkup(
    <Reflections
      reflections={[{ title: "A memory", author: "Sita", body: "Lovely.", date: "2024" }]}
    />,
  );
  it("links contribution to the main app and shows no star ratings", () => {
    expect(html).toContain(`href="${APP_URL}/contribute"`);
    expect(html).toContain("Contribute a memory");
    expect(html).not.toMatch(/star|★|rating/i);
  });
});

describe("SensitivityNotes", () => {
  it("renders each note as an expandable row with a severity label", () => {
    const html = renderToStaticMarkup(
      <SensitivityNotes
        notes={[
          { kind: "sacred-restricted", severity: "high", title: "Restricted", body: "Do not enter." },
          { kind: "other", severity: "info", title: "FYI", body: "Detail." },
        ]}
      />,
    );
    expect(html.match(/<details/g)).toHaveLength(2);
    expect(html).toContain("Sensitive");
    expect(html).toContain("Note");
    expect(html).toContain("Do not enter.");
  });
});

describe("Catalogue", () => {
  it("renders labelled rows", () => {
    const html = renderToStaticMarkup(
      <Catalogue rows={[{ label: "Accession", value: "HG-1" }]} sources={["Survey 1990"]} />,
    );
    expect(html).toContain("Accession");
    expect(html).toContain("HG-1");
    expect(html).toContain("Survey 1990");
  });
});

describe("ContextSection", () => {
  const base = {
    slug: "x", category: "monuments" as const, name: "X", nameNe: "x", transliteration: "x",
    tagline: "", period: "", origin: "", themes: [], significance: [], summary: "", timeline: [],
    media: [], people: [], reflections: [], sensitivity: [], didYouKnow: [], faq: [], catalogue: [],
    news: [], related: [], sources: [],
  };
  it("renders an FAQ accordion and renders nothing for an empty related list", () => {
    const record = { ...base, faq: [{ question: "Why?", answer: "Because." }] };
    const faq = renderToStaticMarkup(
      <ContextSection section={{ key: "faq", id: "faq", title: "FAQ" }} record={record} related={[]} />,
    );
    expect(faq).toContain("<details");
    expect(faq).toContain("Because.");
    const rel = renderToStaticMarkup(
      <ContextSection section={{ key: "related", id: "related", title: "R" }} record={record} related={[]} />,
    );
    expect(rel).toBe("");
  });
  it("links help-improve actions to the main app", () => {
    const html = renderToStaticMarkup(<HelpImprove name="X" />);
    expect(html).toContain(`href="${APP_URL}/contribute"`);
    expect(html).toContain("Report an issue");
  });
});
