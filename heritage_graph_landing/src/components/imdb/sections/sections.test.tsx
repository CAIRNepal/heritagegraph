import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { APP_URL } from "@/lib/config";
import { makeRecord } from "@/test/fixtures";

import { Catalogue } from "./Catalogue";
import { ContextSection, HelpImprove } from "./ContextSection";
import { Reflections } from "./Reflections";
import { SensitivityNotes } from "./SensitivityNotes";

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
  it("renders an FAQ accordion and lists connections grouped by predicate label", () => {
    const record = { ...makeRecord(), faq: [{ question: "Why?", answer: "Because." }] };
    const faq = renderToStaticMarkup(
      <ContextSection section={{ key: "faq", id: "faq", title: "FAQ" }} record={record} />,
    );
    expect(faq).toContain("<details");
    expect(faq).toContain("Because.");
    const rel = renderToStaticMarkup(
      <ContextSection
        section={{ key: "related", id: "related", title: "Connections" }}
        record={{
          ...record,
          relations: [
            {
              predicate: "dedicated_to",
              label: "Dedicated to",
              direction: "out",
              target: { slug: "Q2055566", name: "Pashupati", category: "deities", classLabel: "Deity" },
            },
            {
              predicate: "has_religious_tradition",
              label: "Tradition",
              direction: "out",
              target: { name: "Hinduism", classLabel: "Tradition" },
            },
          ],
        }}
      />,
    );
    expect(rel).toContain("Dedicated to");
    expect(rel).toContain('href="/heritage/Q2055566"');
    // A target with no page of its own is text, not a dead link.
    expect(rel).toContain("Hinduism");
    expect(rel).not.toContain("/heritage/undefined");
  });
  it("links help-improve actions to the main app", () => {
    const html = renderToStaticMarkup(<HelpImprove name="X" />);
    expect(html).toContain(`href="${APP_URL}/contribute"`);
    expect(html).toContain("Report an issue");
  });
});
