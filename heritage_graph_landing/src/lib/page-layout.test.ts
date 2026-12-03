import { describe, expect, it } from "vitest";

import type { HeritageRecord } from "./heritage-record";
import { buildPageLayout } from "./page-layout";

function makeRecord(overrides: Partial<HeritageRecord> = {}): HeritageRecord {
  return {
    slug: "test-record",
    category: "monuments",
    name: "Test Temple",
    nameNe: "परीक्षण मन्दिर",
    transliteration: "Parikshan Mandir",
    tagline: "A test.",
    period: "17th c.",
    origin: "Kathmandu",
    themes: [],
    significance: [],
    summary: "A summary.",
    timeline: [],
    media: [],
    people: [],
    reflections: [],
    sensitivity: [],
    didYouKnow: [],
    faq: [],
    catalogue: [],
    news: [],
    related: [],
    sources: [],
    ...overrides,
  };
}

const keys = (r: HeritageRecord) => buildPageLayout(r).sections.map((s) => s.key);

describe("buildPageLayout sections", () => {
  it("renders only the overview for a record with no optional data", () => {
    expect(keys(makeRecord())).toEqual(["overview"]);
  });

  it("includes a section once its data exists, in page order", () => {
    const record = makeRecord({
      faq: [{ question: "Q?", answer: "A." }],
      significance: [{ label: "UNESCO World Heritage", year: 1979 }],
      timeline: [{ label: "Origin", events: [{ title: "Built", summary: "s", date: "1697" }] }],
      catalogue: [{ label: "Accession", value: "HG-1" }],
    });
    expect(keys(record)).toEqual(["overview", "recognition", "provenance", "faq", "catalogue"]);
  });

  it("hides the timeline when every era is empty", () => {
    expect(keys(makeRecord({ timeline: [{ label: "Origin", events: [] }] }))).not.toContain(
      "provenance",
    );
  });
});

describe("buildPageLayout anchors", () => {
  it("lists anchors only for present anchorable sections, in page order", () => {
    const full = makeRecord({
      timeline: [{ label: "Origin", events: [{ title: "Built", summary: "s", date: "1697" }] }],
      media: [
        { id: "m1", kind: "image", caption: "c", alt: "a", credit: "x", licence: "CC BY 4.0" },
      ],
      reflections: [{ title: "t", author: "a", body: "b", date: "d" }],
      faq: [{ question: "Q?", answer: "A." }],
      catalogue: [{ label: "Accession", value: "HG-1" }],
    });
    expect(buildPageLayout(full).anchors).toEqual([
      { id: "overview", label: "Overview" },
      { id: "provenance", label: "Provenance" },
      { id: "gallery", label: "Gallery" },
      { id: "stories", label: "Stories" },
      { id: "faq", label: "FAQ" },
      { id: "catalogue", label: "Details" },
    ]);
  });

  it("omits anchors for hidden sections", () => {
    expect(buildPageLayout(makeRecord()).anchors).toEqual([{ id: "overview", label: "Overview" }]);
  });

  it("only points anchors at ids of rendered sections", () => {
    const layout = buildPageLayout(makeRecord({ faq: [{ question: "Q?", answer: "A." }] }));
    const ids = layout.sections.map((s) => s.id);
    for (const a of layout.anchors) expect(ids).toContain(a.id);
  });
});

describe("buildPageLayout hero badges", () => {
  it("has no badges when there is no significance or conservation data", () => {
    expect(buildPageLayout(makeRecord()).badges).toEqual([]);
  });

  it("shows significance badges with year, then conservation status", () => {
    const layout = buildPageLayout(
      makeRecord({
        significance: [
          { label: "UNESCO World Heritage", authority: "UNESCO", year: 1979 },
          { label: "National monument" },
        ],
        conservation: { status: "restoration", data: [] },
      }),
    );
    expect(layout.badges).toEqual([
      { kind: "significance", label: "UNESCO World Heritage · 1979" },
      { kind: "significance", label: "National monument" },
      { kind: "conservation", label: "Under restoration" },
    ]);
  });
});

describe("buildPageLayout breadcrumb", () => {
  it("runs Home, category, record with no link on the current page", () => {
    expect(buildPageLayout(makeRecord()).breadcrumb).toEqual([
      { label: "Home", href: "/" },
      { label: "Monuments", href: "/explore?category=monuments" },
      { label: "Test Temple" },
    ]);
  });
});

describe("buildPageLayout category differences", () => {
  const essay = { paragraphs: ["p"], source: "s", keywords: ["k"] };
  const timeline = [{ label: "Life", events: [{ title: "Born", summary: "s", date: "1700" }] }];

  it("labels hero facts per category and skips missing ones", () => {
    const monument = buildPageLayout(makeRecord({ material: "Brick" })).facts;
    expect(monument).toEqual([
      { label: "Period", value: "17th c." },
      { label: "Origin", value: "Kathmandu" },
      { label: "Material", value: "Brick" },
    ]);
    const person = buildPageLayout(makeRecord({ category: "persons" })).facts;
    expect(person).toEqual([
      { label: "Lifespan", value: "17th c." },
      { label: "Birthplace", value: "Kathmandu" },
    ]);
    const festival = buildPageLayout(makeRecord({ category: "festivals" })).facts;
    expect(festival.map((f) => f.label)).toEqual(["When", "Where"]);
  });

  it("titles the people section by category", () => {
    const people = [{ name: "N", role: "r", category: "persons" as const }];
    const title = (category: HeritageRecord["category"]) =>
      buildPageLayout(makeRecord({ category, people })).sections.find((s) => s.key === "people")
        ?.title;
    expect(title("monuments")).toBe("People connected");
    expect(title("festivals")).toBe("People and groups");
    expect(title("persons")).toBe("Connections");
  });

  it("puts the essay before the timeline for people and deities, after it otherwise", () => {
    const order = (category: HeritageRecord["category"]) =>
      keys(makeRecord({ category, essay, timeline }));
    expect(order("persons")).toEqual(["overview", "history", "provenance"]);
    expect(order("deities")).toEqual(["overview", "history", "provenance"]);
    expect(order("monuments")).toEqual(["overview", "provenance", "history"]);
  });

  it("links to the breadcrumb category page for each category", () => {
    const crumb = buildPageLayout(makeRecord({ category: "guthis" })).breadcrumb[1];
    expect(crumb).toEqual({ label: "Guthis", href: "/explore?category=guthis" });
  });
});

describe("buildPageLayout context and catalogue sections", () => {
  it("shows related, themes, news and exhibition only when data exists", () => {
    expect(keys(makeRecord())).not.toContain("related");
    expect(keys(makeRecord())).not.toContain("themes");
    expect(keys(makeRecord())).not.toContain("news");
    expect(keys(makeRecord())).not.toContain("exhibition");
    const full = makeRecord({
      related: ["a"],
      themes: [{ kind: "period", label: "Malla" }],
      news: [{ title: "T", source: "S", url: "https://x.test" }],
      exhibition: { title: "Show", blurb: "B", href: "/explore" },
    });
    expect(keys(full)).toEqual(
      expect.arrayContaining(["related", "themes", "news", "exhibition"]),
    );
  });

  it("orders context before catalogue and news last", () => {
    const k = keys(
      makeRecord({
        related: ["a"],
        faq: [{ question: "q", answer: "a" }],
        catalogue: [{ label: "ID", value: "1" }],
        news: [{ title: "T", source: "S", url: "https://x.test" }],
      }),
    );
    expect(k[k.length - 1]).toBe("news");
    expect(k.indexOf("related")).toBeLessThan(k.indexOf("faq"));
    expect(k.indexOf("faq")).toBeLessThan(k.indexOf("catalogue"));
    expect(k.indexOf("catalogue")).toBeLessThan(k.indexOf("news"));
  });
});

describe("buildPageLayout evidence and media sections", () => {
  const media = (id: string, kind: "image" | "video" | "audio" | "3d") => ({
    id,
    kind,
    caption: id,
    alt: id,
    credit: "c",
    licence: "CC BY",
  });

  it("splits media into gallery, documentaries and 3D viewer sections", () => {
    expect(keys(makeRecord({ media: [media("a", "image")] }))).toEqual(["overview", "gallery"]);
    expect(keys(makeRecord({ media: [media("v", "video")] }))).toEqual(["overview", "documentaries"]);
    expect(keys(makeRecord({ media: [media("m", "3d")] }))).toEqual(["overview", "viewers"]);
  });

  it("shows then and now only when a before/after pair exists", () => {
    const pair = { caption: "c", before: media("b", "image"), after: media("n", "image") };
    expect(keys(makeRecord({ thenAndNow: pair }))).toEqual(["overview", "then-and-now"]);
  });
});
