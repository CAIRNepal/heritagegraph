/**
 * The heritage record: everything a record page can show. Optional or empty
 * fields mean "no data"; the page layout hides the matching sections.
 * No ratings or ranks: importance is conveyed by significance and conservation.
 */

export type HeritageCategory =
  | "monuments"
  | "festivals"
  | "deities"
  | "persons"
  | "guthis"
  | "rituals";

export interface LabelledValue {
  label: string;
  value: string;
}

export interface ThemeTag {
  kind: "period" | "culture" | "material" | "technique";
  label: string;
}

/** A designation or inscription, e.g. UNESCO World Heritage 1979. */
export interface Significance {
  label: string;
  authority?: string;
  year?: number;
}

export type ConservationStatus = "good" | "fair" | "at-risk" | "restoration" | "lost";

export interface Conservation {
  status: ConservationStatus;
  summary?: string;
  /** Physical and conservation data rows (dimensions, condition, last works). */
  data: LabelledValue[];
}

export interface TimelineEvent {
  title: string;
  summary: string;
  date: string;
}

export interface TimelineEra {
  label: string;
  events: TimelineEvent[];
}

export type MediaKind = "image" | "3d" | "audio" | "video";

export interface MediaItem {
  id: string;
  kind: MediaKind;
  caption: string;
  alt: string;
  credit: string;
  licence: string;
  /** Duration label for audio and video, e.g. "12:30". */
  duration?: string;
}

/** A before/after pair of images of the same subject. */
export interface ThenAndNow {
  caption: string;
  before: MediaItem;
  after: MediaItem;
}

export interface ConnectedPerson {
  /** Links to another record when present. */
  slug?: string;
  name: string;
  role: string;
  category: HeritageCategory;
  dates?: string;
}

export interface Reflection {
  title: string;
  author: string;
  body: string;
  date: string;
}

export type SensitivityKind =
  | "human-remains"
  | "sacred-restricted"
  | "colonial-acquisition"
  | "other";
export type SensitivitySeverity = "info" | "caution" | "high";

export interface SensitivityNote {
  kind: SensitivityKind;
  severity: SensitivitySeverity;
  title: string;
  body: string;
}

export interface Curiosity {
  kind: "curiosity" | "misconception" | "inscription" | "connection";
  text: string;
}

export interface FaqItem {
  question: string;
  answer: string;
}

export interface VisitInfo {
  holder: string;
  room?: string;
  hours?: string;
  directions?: string;
}

export interface NewsLink {
  title: string;
  source: string;
  url: string;
}

export interface Essay {
  paragraphs: string[];
  source: string;
  keywords: string[];
}

/** Featured exhibition promo shown on a record page. */
export interface ExhibitionPromo {
  title: string;
  blurb: string;
  href: string;
}

export interface HeritageRecord {
  /** URL id: the record's Wikidata QID (e.g. Q380384). Records with no Wikidata item use a local `hg-` id. */
  slug: string;
  category: HeritageCategory;
  name: string;
  nameNe: string;
  /** Latin-script transliteration of the Nepali name. */
  transliteration: string;
  tagline: string;
  period: string;
  origin: string;
  material?: string;
  themes: ThemeTag[];
  significance: Significance[];
  conservation?: Conservation;
  summary: string;
  visit?: VisitInfo;
  timeline: TimelineEra[];
  media: MediaItem[];
  people: ConnectedPerson[];
  thenAndNow?: ThenAndNow;
  reflections: Reflection[];
  essay?: Essay;
  sensitivity: SensitivityNote[];
  didYouKnow: Curiosity[];
  faq: FaqItem[];
  /** Catalogue record fields: identifiers, dimensions, inscriptions, credit line, etc. */
  catalogue: LabelledValue[];
  news: NewsLink[];
  exhibition?: ExhibitionPromo;
  /** Slugs of related records. */
  related: string[];
  sources: string[];
}
