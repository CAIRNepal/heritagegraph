import type { ItemEntry } from "@/lib/record-kinds";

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
  | "rituals"
  | "places"
  | "traditions"
  | "iconography"
  | "events"
  | "objects"
  | "manuscripts"
  | "documents";

export interface LabelledValue {
  label: string;
  value: string;
}

export interface ThemeTag {
  kind: "period" | "culture" | "material" | "technique";
  label: string;
  /** Present when the thing named has a page of its own. */
  slug?: string;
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

/** Who or what took part in a dated event: "Place: ...", "Carried out by: ...". */
export interface EventPart {
  role: string;
  name: string;
  /** Present only when the named record has a page of its own. */
  slug?: string;
}

export interface TimelineEvent {
  title: string;
  summary: string;
  /** Empty when the record of the event states no date. */
  date: string;
  parts?: EventPart[];
  /** Which sort of dated event this is (production, consecration, ...). */
  type?: string;
  /** The ends of an event's date range, "" for an unknown end. */
  earliest?: string;
  latest?: string;
  /**
   * Set for a record that stands at this place: what its date is of ("Built"),
   * or "". It is worded in the reader's language, in place of `summary`.
   */
  here?: string;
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
  /** Image URLs: card-sized, page-sized and full size. Absent means "no file yet". */
  thumbSrc?: string;
  mediumSrc?: string;
  src?: string;
  /** Where the file is described (e.g. its Wikimedia Commons page) and its licence text. */
  sourceUrl?: string;
  licenceUrl?: string;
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

export interface DataLicence {
  name: string;
  /** Only ever an http(s) address. */
  url?: string;
}

/** What another dataset states about a record. It carries that dataset's licence, not the record's. */
export interface AlsoStated {
  source: string;
  institution?: string;
  licence: DataLicence;
  citation?: string;
  facts: (LabelledValue & { url?: string })[];
}

/** One paragraph and the language it is written in (absent when not stated). */
export interface TaggedText {
  text: string;
  lang?: string;
}

/** The record's narrative as written, and in each language it has been published in. */
export interface Narrative {
  own: TaggedText[];
  byLanguage: Record<string, TaggedText[]>;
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

/** What a list, rail, search suggestion or relation needs to show a record. */
export interface RecordCard {
  /** URL id: the record's Wikidata QID (e.g. Q380384). Records with no Wikidata item use a local `hg-` id. */
  slug: string;
  category: HeritageCategory;
  name: string;
  nameNe: string;
  /** The name in the record's own language (``nameLocalLang``), when it differs from ``name``. */
  nameLocal?: string;
  nameLocalLang?: string;
  /** Names by BCP-47 tag, e.g. `{ ne: "...", tr: "..." }`. */
  labels?: Record<string, string>;
  /** The registered tag of the record's own text; empty or absent when not stated. */
  contentLanguage?: string;
  /** The alias that matched a search, when it differs from the name. */
  matchedLabel?: string;
  summary: string;
  /** Short kind label, e.g. "Temple" or "Festival". */
  type: string;
  location: string;
  /** ISO 3166-1 alpha-2 country code, upper case; empty when not recorded. */
  country: string;
  image?: MediaItem;
}

/** A link between records, named by its ontology predicate (e.g. "dedicated_to"). */
export type Confidence = "certain" | "likely" | "uncertain" | "speculative";

/** What the accepted claim behind a relation holds in support of it. */
export interface RelationEvidence {
  confidence?: Confidence;
  /** The citation written on the claim itself. */
  citation: string;
  /** A registered source; `url` is "" unless it is a web address still in use. */
  source?: { name: string; citation: string; url: string; removed: boolean };
}

export interface RecordRelation {
  predicate: string;
  /** Reader-facing label for this direction, e.g. "Dedicated to". */
  label: string;
  direction: "out" | "in";
  target: {
    /** Present only when the target has a page of its own. */
    slug?: string;
    name: string;
    category?: HeritageCategory;
    /** The type the record holds ("Temple"), else its class. */
    classLabel: string;
    image?: MediaItem;
  };
  /** For an identification of two deities: which kind it is, "" when unstated. */
  syncreticType?: string;
  evidence?: RelationEvidence;
  /** How many public records hold this same relation to the target. */
  targetLinked?: number;
}

/** How many links of one sort a record has; the page may hold only some of them. */
export interface RelationGroup {
  predicate: string;
  direction: "out" | "in";
  label: string;
  total: number;
  /** At a place: the type of the records counted. */
  type?: string;
  syncreticType?: string;
  /** How many of them are monuments; absent from older backends. */
  monuments?: number;
  /** The weakest confidence among them, and among the monuments; "" for certain. */
  confidence?: Confidence | "";
  monumentConfidence?: Confidence | "";
}

export interface RecordOntology {
  classLabel: string;
  classIri: string;
  crmLabel: string;
  crmIri: string;
}

export interface SourceCitation {
  name: string;
  citation: string;
  url?: string;
  /** "registered" sources are catalogued; "inline" ones are a line written on the record itself. */
  kind?: "registered" | "inline";
  author?: string;
  year?: string;
  sourceType?: string;
  language?: string;
  licence?: string;
  /** Taken down. Still shown, with its reason, so the provenance trail is not silently shortened. */
  removed?: boolean;
  removedAt?: string;
  removalReason?: string;
}

/** Where one field of the record (its labels, its images) came from, apart from the record's own source. */
export interface FieldProvenance {
  field: string;
  label: string;
  note: string;
}

/** One published state of a record. A citation names one, so it keeps meaning the same thing. */
export interface RecordVersion {
  number: number;
  publishedAt: string;
  summary: string;
  photoCount: number;
}

/** The version a page shows, and the newest one that exists. */
export interface ShownVersion extends RecordVersion {
  latest: number;
  isLatest: boolean;
}

/** A photograph a curator withdrew (consent revoked, wrong subject); shown as a notice, never as an image. */
export interface WithdrawnPhoto {
  id: string;
  withdrawnAt: string;
  reason: string;
}

export interface HeritageRecord extends RecordCard {
  /** The lead and essay paragraphs with their languages, for reading in the visitor's language. */
  narrative: Narrative;
  /** The record's own row, `hg-<kind>-<pk>`, even when the URL id is a QID. Drives contribute links. */
  ref?: string;
  /** The Wikidata item, when the record is linked to one. */
  wikidataId?: string;
  /** The DBpedia resource and its English Wikipedia article, when a curator or the importer linked them. */
  dbpediaUrl?: string;
  wikipediaUrl?: string;
  /** Absent when the backend has no version history for the record yet. */
  version?: ShownVersion;
  withdrawnMedia: WithdrawnPhoto[];
  ontology?: RecordOntology;
  relations: RecordRelation[];
  /** Absent from backends that do not count relations by group. */
  relationGroups?: RelationGroup[];
  coordinates?: { lat: number; lng: number };
  /** Evidence trail: who says this, in what words. */
  citations: SourceCitation[];
  alsoStated?: AlsoStated[];
  /** Per-field provenance, e.g. "Names and labels: Wikidata Q123, retrieved ...". */
  fieldProvenance?: FieldProvenance[];
  /** Licence statement for the record's data. */
  dataLicence?: string;
  /** The licence of this record's data by name, from the submission it came from. */
  licence?: DataLicence;
  /** The catalogue entry of an object, manuscript or document; absent for other kinds. */
  item?: ItemEntry;
  updatedAt?: string;
  /** Latin-script transliteration of the Nepali name, when known. */
  transliteration: string;
  tagline: string;
  period: string;
  origin: string;
  material?: string;
  themes: ThemeTag[];
  significance: Significance[];
  conservation?: Conservation;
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

export const CATEGORIES_IN_ORDER: HeritageCategory[] = [
  "monuments",
  "festivals",
  "deities",
  "persons",
  "guthis",
  "rituals",
  "places",
  "traditions",
  "iconography",
  "events",
  "objects",
  "manuscripts",
  "documents",
];

/** Categories added later: offered to visitors only once they hold a published record. */
export const OPTIONAL_CATEGORIES: ReadonlySet<HeritageCategory> = new Set<HeritageCategory>([
  "places",
  "traditions",
  "iconography",
  "events",
  "objects",
  "manuscripts",
  "documents",
]);

/** The categories to offer: every original one, and each later one that has a record. */
/** Predicates that say where a record is. A hypothesised location is not one. */
export const LOCATION_PREDICATES: ReadonlySet<string> = new Set([
  "has_current_location",
  "located_in",
  "took_place_at",
  "start_place",
]);

/** Categories that are not anywhere: a country a row carries is not their location. */
export const PLACELESS_CATEGORIES: ReadonlySet<string> = new Set(["traditions", "deities", "manuscripts", "documents"]);

/** Categories the story player was written for. */
export const STORY_CATEGORIES: ReadonlySet<string> = new Set([
  "monuments",
  "festivals",
  "deities",
  "persons",
  "guthis",
  "rituals",
]);

export function offeredCategories(counts?: Partial<Record<string, number>> | null): HeritageCategory[] {
  return CATEGORIES_IN_ORDER.filter((c) => !OPTIONAL_CATEGORIES.has(c) || (counts?.[c] ?? 0) > 0);
}

export function isHeritageCategory(value: string | null | undefined): value is HeritageCategory {
  return !!value && (CATEGORIES_IN_ORDER as string[]).includes(value);
}

/** A record URL id: a Wikidata QID, or a local `hg-` reference. */
export const RECORD_ID_PATTERN = /^(Q[1-9][0-9]{0,12}|hg-[a-z]+-[0-9]{1,12})$/;

export function isRecordId(value: string): boolean {
  return RECORD_ID_PATTERN.test(value);
}
