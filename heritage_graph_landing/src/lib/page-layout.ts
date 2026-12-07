import type { ConservationStatus, HeritageCategory, HeritageRecord } from "./heritage-record";

export type SectionKey =
  | "overview"
  | "recognition"
  | "provenance"
  | "gallery"
  | "documentaries"
  | "viewers"
  | "then-and-now"
  | "people"
  | "stories"
  | "related"
  | "themes"
  | "history"
  | "sensitivity"
  | "did-you-know"
  | "exhibition"
  | "faq"
  | "catalogue"
  | "sources"
  | "conservation"
  | "news";

export interface LayoutSection {
  key: SectionKey;
  /** DOM id, used for anchors. */
  id: string;
  title: string;
}

interface SectionDef {
  key: SectionKey;
  title: string;
  /** Sub-navigation label; sections without one get no anchor. */
  anchor?: string;
  hasData: (r: HeritageRecord) => boolean;
}

const DEFS: Record<SectionKey, SectionDef> = {
  // The hero already shows the summary, so Overview earns its place only with visiting details.
  overview: { key: "overview", title: "Overview", anchor: "Overview", hasData: (r) => !!r.visit },
  recognition: { key: "recognition", title: "Recognition", hasData: (r) => r.significance.length > 0 },
  provenance: {
    key: "provenance",
    title: "Timeline",
    anchor: "Provenance",
    hasData: (r) => r.timeline.some((era) => era.events.length > 0),
  },
  // The lead image is the hero, so a gallery needs at least one more.
  gallery: {
    key: "gallery",
    title: "Gallery",
    anchor: "Gallery",
    hasData: (r) => r.media.filter((m) => m.kind === "image").length > 1,
  },
  documentaries: {
    key: "documentaries",
    title: "Documentaries and talks",
    hasData: (r) => r.media.some((m) => m.kind === "video" || m.kind === "audio"),
  },
  viewers: {
    key: "viewers",
    title: "3D and deep zoom",
    hasData: (r) => r.media.some((m) => m.kind === "3d"),
  },
  "then-and-now": { key: "then-and-now", title: "Then and now", hasData: (r) => !!r.thenAndNow },
  people: { key: "people", title: "People connected", hasData: (r) => r.people.length > 0 },
  stories: { key: "stories", title: "Visitor reflections", anchor: "Stories", hasData: (r) => r.reflections.length > 0 },
  related: {
    key: "related",
    title: "Connections",
    anchor: "Connections",
    hasData: (r) => r.relations.length > 0,
  },
  // Traditions are shown as tags in the hero, so this section never renders on its own.
  themes: { key: "themes", title: "Explore themes", hasData: () => false },
  history: { key: "history", title: "History and significance", hasData: (r) => !!r.essay },
  sensitivity: {
    key: "sensitivity",
    title: "Sensitivity and context notes",
    hasData: (r) => r.sensitivity.length > 0,
  },
  "did-you-know": { key: "did-you-know", title: "Did you know", hasData: (r) => r.didYouKnow.length > 0 },
  exhibition: { key: "exhibition", title: "Featured exhibition", hasData: (r) => !!r.exhibition },
  faq: { key: "faq", title: "FAQ", anchor: "FAQ", hasData: (r) => r.faq.length > 0 },
  catalogue: { key: "catalogue", title: "Catalogue record", anchor: "Details", hasData: (r) => r.catalogue.length > 0 },
  // Always present: a record with no recorded source says so, and a removed source stays visible.
  sources: { key: "sources", title: "Sources and provenance", anchor: "Sources", hasData: () => true },
  conservation: {
    key: "conservation",
    title: "Physical and conservation data",
    hasData: (r) => !!r.conservation && r.conservation.data.length > 0,
  },
  news: { key: "news", title: "News and research", hasData: (r) => r.news.length > 0 },
};

const DEFAULT_ORDER: SectionKey[] = [
  "overview",
  "recognition",
  "provenance",
  "gallery",
  "documentaries",
  "viewers",
  "then-and-now",
  "people",
  "stories",
  "related",
  "themes",
  "history",
  "sensitivity",
  "did-you-know",
  "exhibition",
  "faq",
  "catalogue",
  "sources",
  "conservation",
  "news",
];

export interface Anchor {
  id: string;
  label: string;
}

export interface HeroBadge {
  kind: "significance" | "conservation";
  label: string;
}

export interface BreadcrumbItem {
  label: string;
  /** Absent on the current page. */
  href?: string;
}

export interface HeroFact {
  label: string;
  value: string;
}

export interface PageLayout {
  facts: HeroFact[];
  sections: LayoutSection[];
  anchors: Anchor[];
  badges: HeroBadge[];
  breadcrumb: BreadcrumbItem[];
}

export const CATEGORY_LABEL: Record<HeritageCategory, string> = {
  monuments: "Monument",
  festivals: "Festival",
  deities: "Deity",
  persons: "Person",
  guthis: "Guthi",
  rituals: "Ritual",
};

export const CATEGORY_PLURAL: Record<HeritageCategory, string> = {
  monuments: "Monuments",
  festivals: "Festivals",
  deities: "Deities",
  persons: "People",
  guthis: "Guthis",
  rituals: "Rituals",
};

export const CONSERVATION_LABEL: Record<ConservationStatus, string> = {
  good: "Good condition",
  fair: "Fair condition",
  "at-risk": "At risk",
  restoration: "Under restoration",
  lost: "Lost",
};

const FACT_LABELS: Record<HeritageCategory, { period: string; origin: string }> = {
  monuments: { period: "Built", origin: "Location" },
  festivals: { period: "When", origin: "Where" },
  deities: { period: "Era", origin: "Principal shrine" },
  persons: { period: "Lifespan", origin: "Birthplace" },
  guthis: { period: "Founded", origin: "Based in" },
  rituals: { period: "Observed", origin: "Place" },
};

const PEOPLE_TITLE: Partial<Record<HeritageCategory, string>> = {
  festivals: "People and groups",
  guthis: "People and groups",
  persons: "Connections",
  deities: "Connections",
  rituals: "People and groups",
};

/** People and deities lead with narrative; everything else leads with the timeline. */
function sectionOrder(category: HeritageCategory): SectionKey[] {
  if (category !== "persons" && category !== "deities") return DEFAULT_ORDER;
  const order: SectionKey[] = DEFAULT_ORDER.filter((k) => k !== "history");
  order.splice(order.indexOf("provenance"), 0, "history");
  return order;
}

export function buildPageLayout(record: HeritageRecord): PageLayout {
  const present = sectionOrder(record.category)
    .map((key) => DEFS[key]).filter((def) => def.hasData(record));
  const sections = present.map((def) => ({
    key: def.key,
    id: def.key,
    title: def.key === "people" ? (PEOPLE_TITLE[record.category] ?? def.title) : def.title,
  }));
  const anchors = present.flatMap((def) =>
    def.anchor ? [{ id: def.key as string, label: def.anchor }] : [],
  );

  const badges: HeroBadge[] = record.significance.map((s) => ({
    kind: "significance",
    label: s.year ? `${s.label} · ${s.year}` : s.label,
  }));
  if (record.conservation) {
    badges.push({ kind: "conservation", label: CONSERVATION_LABEL[record.conservation.status] });
  }

  const breadcrumb: BreadcrumbItem[] = [
    { label: "Home", href: "/" },
    { label: CATEGORY_PLURAL[record.category], href: `/explore?category=${record.category}` },
    { label: record.name },
  ];

  const labels = FACT_LABELS[record.category];
  const facts: HeroFact[] = [
    { label: labels.period, value: record.period },
    { label: labels.origin, value: record.origin },
    ...(record.material ? [{ label: "Material", value: record.material }] : []),
  ].filter((f) => f.value);

  return { facts, sections, anchors, badges, breadcrumb };
}
