import type { ApiAlsoStated, ApiCard, ApiImage, ApiRecord, ApiRelatedRecord, ApiRelation, ApiVersion } from "@/lib/catalog-api";
import { PUBLIC_API_URL } from "@/lib/config";
import {
  type AlsoStated,
  isHeritageCategory,
  LOCATION_PREDICATES,
  type ConnectedPerson,
  type FieldProvenance,
  type HeritageCategory,
  type HeritageRecord,
  type LabelledValue,
  type MediaItem,
  type RecordCard,
  type Confidence,
  type RecordRelation,
  type RelationEvidence,
  type RecordVersion,
  type SourceCitation,
  type ThemeTag,
  type TimelineEra,
  type TimelineEvent,
} from "@/lib/heritage-record";
import { ITEM_CATEGORIES, cardSummary, guthiNotes, itemEntry, itemNotes, webAddress } from "@/lib/record-kinds";
import type { RelatedRecord } from "@/lib/record-source";

/**
 * Backend payload -> the types the pages render. Pure, so it is tested without a network.
 *
 * Principle: show only what the data says. A field the backend does not have
 * becomes an empty value here and the page layout hides the matching section;
 * nothing is invented to fill a section.
 */

const CATEGORY_FALLBACK: HeritageCategory = "monuments";

function category(value: string | null | undefined): HeritageCategory {
  return isHeritageCategory(value) ? value : CATEGORY_FALLBACK;
}

export function humanize(value: string): string {
  // Class names ("DhungeDhara") read as words; the backend's labels do the same.
  let s = value.replace(/(\p{Ll})(?=\p{Lu})/gu, "$1 ").replace(/[_-]+/g, " ").trim();
  if (s === s.toUpperCase()) s = s.replace(/\u0130/g, "i").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Photos uploaded to HeritageGraph come as paths on the API host; the browser needs its public address. */
function hostedUrl(img: ApiImage, url: string): string;
function hostedUrl(img: ApiImage, url: string | undefined): string | undefined;
function hostedUrl(img: ApiImage, url: string | undefined): string | undefined {
  if (!url || !img.hosted || !url.startsWith("/")) return url;
  return `${PUBLIC_API_URL}${url}`;
}

export function toMedia(img: ApiImage, name: string, index: number): MediaItem {
  const credit = [img.artist, img.source].filter(Boolean).join(" · ") || "Wikimedia Commons";
  // An uploaded photo carries its own description; an imported one only has the record's name.
  const fallbackAlt = index === 0 ? name : `${name}, image ${index + 1}`;
  return {
    id: img.media_id ? `photo-${img.media_id}` : img.file || `${index}`,
    kind: "image",
    caption: img.caption || name,
    alt: img.alt || fallbackAlt,
    credit,
    licence: img.license || "Licence not stated",
    thumbSrc: hostedUrl(img, img.thumb_url),
    mediumSrc: hostedUrl(img, img.medium_url),
    src: hostedUrl(img, img.url),
    sourceUrl: img.description_url || undefined,
    licenceUrl: img.license_url || undefined,
  };
}

export function toCard(api: ApiCard): RecordCard {
  return {
    slug: api.id,
    category: category(api.category),
    name: api.name,
    nameNe: api.name_ne,
    nameLocal: api.name_local || undefined,
    nameLocalLang: api.name_local_lang || undefined,
    labels: api.labels,
    contentLanguage: api.content_language || undefined,
    matchedLabel: api.matched_label || undefined,
    summary: cardSummary(category(api.category), api.summary),
    type: api.type ? humanize(api.type) : api.class_label,
    location: api.location,
    country: (api.country ?? "").toUpperCase(),
    image: api.image ? toMedia(api.image, api.name, 0) : undefined,
  };
}

export function toRelated(api: ApiRelatedRecord): RelatedRecord {
  return {
    ...toCard(api),
    because: api.because.map(({ kind, id, name }) => ({ kind, slug: id, name })),
  };
}

export function toRelation(r: ApiRelation): RecordRelation {
  const linkable = r.target.linkable && !!r.target.id;
  return {
    predicate: r.predicate,
    label: r.label,
    direction: r.direction,
    target: {
      slug: linkable ? r.target.id : undefined,
      name: r.target.name,
      category: linkable ? category(r.target.category) : undefined,
      classLabel: r.target.type || r.target.class_label,
      image: r.target.image ? toMedia(r.target.image, r.target.name, 0) : undefined,
    },
    syncreticType: r.syncretic_type || undefined,
    evidence: toEvidence(r),
    targetLinked: r.target_linked,
  };
}

const CONFIDENCES: readonly string[] = ["certain", "likely", "uncertain", "speculative"];

function toEvidence(r: ApiRelation): RelationEvidence | undefined {
  const confidence = CONFIDENCES.includes(r.evidence?.confidence ?? "")
    ? (r.evidence!.confidence as Confidence)
    : undefined;
  const source = r.evidence?.source;
  const citation = r.source_citation ?? "";
  if (!confidence && !citation && !source) return undefined;
  return {
    confidence,
    citation,
    source: source ? { ...source, url: /^https?:\/\//i.test(source.url) ? source.url : "" } : undefined,
  };
}

function fact(facts: ApiRecord["facts"], label: string): string {
  return facts.find((f) => f.label === label)?.value ?? "";
}

/** Catalogue facts that date a record (mirrors the backend's dating facts). */
const DATE_FACTS = new Set(["Built", "When", "Born", "Died", "Created", "Began"]);

/** A sortable year from a formatted date ("c. 1702", "325 CE", "200 BCE"), else null. */
function yearOf(date: string): number | null {
  // Unknown digits count as zero: "17XX" is the 1700s, not the year 17.
  const m = date.match(/(\d{1,4})([Xx]{0,3})/);
  if (!m) return null;
  const year = Number(m[1]) * 10 ** m[2].length;
  return /BCE?/i.test(date) ? -year : year;
}

/** A source typed on the record that only repeats the start of a registered one adds nothing. */
function repeatsRegistered(source: ApiRecord["sources"][number], all: ApiRecord["sources"]): boolean {
  const said = source.citation.trim();
  return source.kind === "inline" && said !== "" && all.some((s) => s.kind === "registered" && s.citation.startsWith(said));
}

export function toCitation(s: ApiRecord["sources"][number]): SourceCitation {
  return {
    name: s.name,
    citation: s.citation,
    url: s.url || undefined,
    kind: s.kind,
    author: s.author || undefined,
    year: s.year || undefined,
    sourceType: s.source_type || undefined,
    language: s.language || undefined,
    licence: s.licence || undefined,
    removed: s.status === "removed",
    removedAt: s.removed_at ?? undefined,
    removalReason: s.removal_reason || undefined,
  };
}

const FIELD_LABELS: Record<string, string> = {
  labels: "Names and labels",
  media: "Images",
  description: "Description",
  coordinates: "Coordinates",
  point: "Coordinates",
  construction_date: "Date",
};

/** Per-field provenance as readable rows; unknown field keys are humanised, never dropped. */
export function toFieldProvenance(raw: Record<string, string> | undefined): FieldProvenance[] {
  return Object.entries(raw ?? {})
    .filter(([, note]) => note)
    .map(([field, note]) => ({
      field,
      label: FIELD_LABELS[field] ?? field.replace(/[_-]+/g, " ").replace(/^./, (c) => c.toUpperCase()),
      note,
    }));
}

/**
 * People connected to the record: related person records, each with the
 * relation as their role. Only accepted, published relations reach the API.
 */
export function toPeople(api: ApiRecord): ConnectedPerson[] {
  const seen = new Set<string>();
  const people: ConnectedPerson[] = [];
  for (const r of api.relations) {
    if (r.target.category !== "persons" || !r.target.name || seen.has(r.target.name)) continue;
    seen.add(r.target.name);
    people.push({
      slug: r.target.linkable && r.target.id ? r.target.id : undefined,
      name: r.target.name,
      role: r.label,
      category: "persons",
      dates: r.target.date ? `${(r.target.date_label || "").toLowerCase()} ${r.target.date}`.trim() : undefined,
    });
  }
  return people;
}

/**
 * A timeline from what is recorded: the record's own dating facts plus related
 * records that carry a date, and the productions, consecrations, enshrinements
 * and transfers of custody that concern it, in year order. Without any of those
 * events, fewer than two dated entries is not a timeline (the hero already shows
 * a single date), so it stays empty.
 */
export function toTimeline(api: ApiRecord): TimelineEra[] {
  const events: TimelineEvent[] = [];
  for (const f of api.facts) {
    if (DATE_FACTS.has(f.label) && f.value) {
      events.push({ title: f.label, summary: api.name, date: f.value });
    }
  }
  for (const r of api.relations) {
    if (!r.target.date || !r.target.name) continue;
    // "Place of · Built" reads as nonsense; a record standing here says so.
    const here = r.direction === "in" && LOCATION_PREDICATES.has(r.predicate);
    events.push({
      title: r.target.name,
      summary: here ? "" : [r.label, r.target.date_label].filter(Boolean).join(" · "),
      date: r.target.date,
      ...(here ? { here: r.target.date_label ?? "" } : {}),
    });
  }
  for (const e of api.events ?? []) {
    events.push({
      title: e.name || e.label,
      summary: e.label,
      date: e.date,
      type: e.type,
      earliest: e.date_earliest,
      latest: e.date_latest,
      parts: e.parts.map((p) => ({ role: p.role, name: p.name, slug: p.id || undefined })),
    });
  }
  if (events.length < 2 && !api.events?.length) return [];
  // Undated-looking values keep their order, after every dated one.
  const year = (e: TimelineEvent) => yearOf(e.date) ?? Number.MAX_SAFE_INTEGER;
  events.sort((a, b) => year(a) - year(b));
  return [{ label: "Recorded dates", events }];
}

export function toVersion(v: ApiVersion): RecordVersion {
  return { number: v.number, publishedAt: v.published_at, summary: v.summary, photoCount: v.photo_count };
}

function toAlsoStated(a: ApiAlsoStated): AlsoStated {
  return {
    source: a.source,
    institution: a.institution || undefined,
    licence: { name: a.licence, url: webAddress(a.licence_url) },
    citation: a.citation || undefined,
    facts: a.facts.map((f) => ({ label: f.label, value: f.value, url: webAddress(f.value) })),
  };
}

export function toRecord(api: ApiRecord): HeritageRecord {
  const card = toCard(api);
  const relations = api.relations.filter((r) => r.target.name).map(toRelation);
  // A tradition is a culture the record belongs to, shown as a tag that opens its page.
  const themes: ThemeTag[] = relations
    .filter((r) => r.predicate === "has_religious_tradition" && r.direction === "out")
    .map((r) => ({ kind: "culture" as const, label: r.target.name, ...(r.target.slug ? { slug: r.target.slug } : {}) }));

  const item = ITEM_CATEGORIES.has(card.category) ? itemEntry(card.category, api) : undefined;
  const when = item
    ? item.date || item.dateText
    : fact(api.facts, "Built") ||
      fact(api.facts, "When") ||
      fact(api.facts, "Born") ||
      fact(api.facts, "Created") ||
      fact(api.facts, "Began");
  const notes = (text: string) => (item ? itemNotes(text, api.facts) : text);
  const guthi = card.category === "guthis" ? guthiNotes(api.paragraphs) : undefined;
  const paragraphs = guthi ? guthi.prose : api.paragraphs.map(notes).filter(Boolean);
  const [lead, ...more] = paragraphs;
  const place =
    card.location ||
    relations.find((r) => r.direction === "out" && LOCATION_PREDICATES.has(r.predicate))?.target.name ||
    "";

  // A fact the record already states (its place, say) is not repeated from the notes.
  const fromNotes = (guthi?.facts ?? []).filter((n) => !api.facts.some((f) => f.value === n.value));
  const catalogue: LabelledValue[] = item ? item.facts : [...api.facts, ...fromNotes];

  const linked = relations.flatMap((r) => (r.target.slug ? [r.target.slug] : []));

  const own = card.contentLanguage || undefined;
  const narrative = {
    own: paragraphs.map((text) => ({ text, lang: own })),
    byLanguage: Object.fromEntries(
      Object.entries(api.paragraphs_by_language ?? {}).map(([lang, ps]) => [
        lang,
        ps
          .map((p) => ({ text: guthi ? guthiNotes([p.text]).prose.join("") : notes(p.text), lang: p.lang || undefined }))
          .filter((p) => p.text),
      ]),
    ),
  };

  return {
    ...card,
    narrative,
    ref: api.ref,
    wikidataId: api.wikidata_id ?? undefined,
    dbpediaUrl: api.external_ids?.dbpedia || undefined,
    wikipediaUrl: api.external_ids?.wikipedia || undefined,
    version: api.version
      ? { ...toVersion(api.version), latest: api.version.latest, isLatest: api.version.is_latest }
      : undefined,
    withdrawnMedia: (api.withdrawn_media ?? []).map((w) => ({
      id: `photo-${w.media_id}`,
      withdrawnAt: w.withdrawn_at,
      reason: w.reason,
    })),
    ontology: {
      classLabel: api.ontology.class_label,
      classIri: api.ontology.class_iri,
      crmLabel: api.ontology.crm_label,
      crmIri: api.ontology.crm_iri,
    },
    relations,
    relationGroups: api.relation_groups?.map(({ syncretic_type, monument_confidence, ...g }) => ({
      ...g,
      monumentConfidence: monument_confidence,
      syncreticType: syncretic_type || undefined,
    })),
    coordinates: api.coordinates ?? undefined,
    citations: api.sources.filter((s) => !repeatsRegistered(s, api.sources)).map(toCitation),
    fieldProvenance: toFieldProvenance(api.field_provenance),
    dataLicence: api.license || undefined,
    licence: api.licence?.name ? { name: api.licence.name, url: webAddress(api.licence.url) } : undefined,
    item,
    alsoStated: (api.also_stated ?? []).map(toAlsoStated),
    updatedAt: api.updated_at ?? undefined,
    transliteration: "",
    tagline: [card.type, place].filter(Boolean).join(" · "),
    period: when,
    origin: place,
    themes,
    significance: [],
    summary: lead ?? "",
    timeline: toTimeline(api),
    media: api.media.map((m, i) => toMedia(m, api.name, i)),
    people: toPeople(api),
    reflections: [],
    // An item's notes are shown together under its entry, not split into an essay.
    essay:
      !item && more.length > 0 ? { paragraphs: more, source: api.sources[0]?.name ?? "", keywords: [] } : undefined,
    sensitivity: [],
    didYouKnow: [],
    faq: [],
    catalogue,
    news: [],
    related: [...new Set(linked)],
    sources: api.sources.map((s) => [s.name, s.citation].filter(Boolean).join(": ")),
  };
}
