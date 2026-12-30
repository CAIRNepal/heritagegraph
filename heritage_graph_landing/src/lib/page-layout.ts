import type { ConservationStatus, HeritageCategory, HeritageRecord } from "./heritage-record";
import { ITEM_CATEGORIES } from "./record-kinds";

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
  /** How many of `sections` come before "Where it is". */
  whereIndex: number;
}

export const CATEGORY_LABEL: Record<HeritageCategory, string> = {
  monuments: "Monument",
  festivals: "Festival",
  deities: "Deity",
  persons: "Person",
  guthis: "Guthi",
  rituals: "Ritual",
  places: "Place",
  traditions: "Tradition",
  iconography: "Iconographic object",
  events: "Historical event",
  objects: "Object",
  manuscripts: "Manuscript",
  documents: "Document",
};

export const CATEGORY_PLURAL: Record<HeritageCategory, string> = {
  monuments: "Monuments",
  festivals: "Festivals",
  deities: "Deities",
  persons: "People",
  guthis: "Guthis",
  rituals: "Rituals",
  places: "Places",
  traditions: "Traditions",
  iconography: "Iconography",
  events: "Events",
  objects: "Objects",
  manuscripts: "Manuscripts",
  documents: "Documents",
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
  places: { period: "Date", origin: "Within" },
  traditions: { period: "Date", origin: "Place" },
  iconography: { period: "Created", origin: "Location" },
  events: { period: "Began", origin: "Place" },
  objects: { period: "Date", origin: "Location" },
  manuscripts: { period: "Date", origin: "Place" },
  documents: { period: "Published", origin: "Place" },
};

const PEOPLE_TITLE: Partial<Record<HeritageCategory, string>> = {
  festivals: "People and groups",
  guthis: "People and groups",
  persons: "Connections",
  deities: "Connections",
  rituals: "People and groups",
  places: "Connections",
  traditions: "Connections",
  events: "People and groups",
};

/** A place, deity or tradition is read by what is connected to it, before where it is. */
const CONNECTIONS_FIRST: ReadonlySet<HeritageCategory> = new Set(["places", "deities", "traditions"]);
const AHEAD_OF_WHERE: ReadonlySet<SectionKey> = new Set(["overview", "related", "gallery"]);

/**
 * People and deities lead with narrative; everything else leads with the timeline.
 * A festival's connections (where it is held, whom it honours) follow its dates.
 */
function sectionOrder(category: HeritageCategory): SectionKey[] {
  let order = DEFAULT_ORDER;
  const move = (keys: SectionKey[], before: SectionKey) => {
    order = order.filter((k) => !keys.includes(k));
    order.splice(order.indexOf(before), 0, ...keys);
  };
  if (category === "persons" || category === "deities") move(["history"], "provenance");
  if (category === "festivals") move(["related"], "gallery");
  // A catalogued item is read by its entry first.
  if (ITEM_CATEGORIES.has(category)) move(["catalogue"], "provenance");
  if (CONNECTIONS_FIRST.has(category)) {
    move(["related", "gallery"], order.find((k) => k !== "overview")!);
  }
  return order;
}

/**
 * Message key for each English label this module produces (section titles,
 * anchors, crumbs, category, condition and fact labels). The English text stays
 * the data; a component looks its translation up with `layoutTextKey`.
 */
const LAYOUT_TEXT_KEYS: Readonly<Record<string, string>> = {
  "Overview": "record.layout.overview",
  "Recognition": "record.layout.recognition",
  "Timeline": "record.layout.timeline",
  "Gallery": "record.layout.gallery",
  "Documentaries and talks": "record.layout.documentaries",
  "3D and deep zoom": "record.layout.viewers",
  "Then and now": "record.layout.thenAndNow",
  "People connected": "record.layout.peopleConnected",
  "Visitor reflections": "record.layout.reflections",
  "Connections": "record.layout.connections",
  "Explore themes": "record.layout.themes",
  "History and significance": "record.layout.history",
  "Sensitivity and context notes": "record.layout.sensitivity",
  "Did you know": "record.layout.didYouKnow",
  "Featured exhibition": "record.layout.exhibition",
  "FAQ": "record.layout.faq",
  "Catalogue record": "record.layout.catalogue",
  "Sources and provenance": "record.layout.sourcesProvenance",
  "Physical and conservation data": "record.layout.conservation",
  "News and research": "record.layout.news",
  "People and groups": "record.layout.peopleGroups",
  "Provenance": "record.layout.provenance",
  "Stories": "record.layout.stories",
  "Details": "record.layout.details",
  "Sources": "record.layout.sources",
  "Where": "record.layout.where",
  "Home": "record.layout.home",
  "Monument": "record.layout.monument",
  "Festival": "record.layout.festival",
  "Deity": "record.layout.deity",
  "Person": "record.layout.person",
  "Guthi": "record.layout.guthi",
  "Ritual": "record.layout.ritual",
  "Monuments": "record.layout.monuments",
  "Festivals": "record.layout.festivals",
  "Deities": "record.layout.deities",
  "People": "record.layout.people",
  "Guthis": "record.layout.guthis",
  "Rituals": "record.layout.rituals",
  "Iconographic object": "record.layout.iconographicObject",
  "Historical event": "record.layout.historicalEvent",
  "Tradition": "record.layout.tradition",
  "Places": "record.layout.places",
  "Traditions": "record.layout.traditions",
  "Iconography": "record.layout.iconography",
  "Events": "record.layout.events",
  "Within": "record.layout.within",
  "Created": "record.layout.created",
  "Object": "record.layout.object",
  "Manuscript": "record.layout.manuscript",
  "Document": "record.layout.document",
  "Objects": "record.layout.objects",
  "Manuscripts": "record.layout.manuscripts",
  "Documents": "record.layout.documents",
  "Quick facts": "record.layout.quickFacts",
  "Published": "record.layout.published",
  "Began": "record.layout.began",
  "Good condition": "record.layout.good",
  "Fair condition": "record.layout.fair",
  "At risk": "record.layout.atRisk",
  "Under restoration": "record.layout.restoration",
  "Lost": "record.layout.lost",
  "Built": "record.layout.built",
  "Location": "record.layout.location",
  "When": "record.layout.when",
  "Era": "record.layout.era",
  "Principal shrine": "record.layout.principalShrine",
  "Lifespan": "record.layout.lifespan",
  "Birthplace": "record.layout.birthplace",
  "Founded": "record.layout.founded",
  "Based in": "record.layout.basedIn",
  "Observed": "record.layout.observed",
  "Place": "record.layout.place",
  "Material": "record.layout.material",
  "Date": "record.layout.date",
  "Kind": "record.layout.kind",
  "Source": "record.layout.source",
};

/** The message key for one of this module's English labels, or undefined for anything else (record data). */
export function layoutTextKey(text: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(LAYOUT_TEXT_KEYS, text) ? LAYOUT_TEXT_KEYS[text] : undefined;
}

export function buildPageLayout(record: HeritageRecord): PageLayout {
  const present = sectionOrder(record.category)
    .map((key) => DEFS[key]).filter((def) => def.hasData(record));
  const sections = present.map((def) => ({
    key: def.key,
    id: def.key,
    title:
      def.key === "people"
        ? (PEOPLE_TITLE[record.category] ?? def.title)
        : def.key === "catalogue" && ITEM_CATEGORIES.has(record.category)
          ? "Quick facts"
          : def.title,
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

  const ahead = CONNECTIONS_FIRST.has(record.category) ? AHEAD_OF_WHERE : new Set<SectionKey>(["overview"]);
  const next = sections.findIndex((s) => !ahead.has(s.key));
  const whereIndex = next < 0 ? sections.length : next;

  return { facts, sections, anchors, badges, breadcrumb, whereIndex };
}
