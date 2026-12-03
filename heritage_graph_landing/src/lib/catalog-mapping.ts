import type { ApiCard, ApiImage, ApiRecord, ApiRelation } from "@/lib/catalog-api";
import {
  isHeritageCategory,
  type HeritageCategory,
  type HeritageRecord,
  type LabelledValue,
  type MediaItem,
  type RecordCard,
  type RecordRelation,
  type ThemeTag,
} from "@/lib/heritage-record";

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

function humanize(value: string): string {
  const s = value.replace(/[_-]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function toMedia(img: ApiImage, name: string, index: number): MediaItem {
  const credit = [img.artist, img.source].filter(Boolean).join(" · ") || "Wikimedia Commons";
  return {
    id: img.file || `${index}`,
    kind: "image",
    // The record name is the only per-image description we hold, so it is the honest caption and alt.
    caption: name,
    alt: index === 0 ? name : `${name}, image ${index + 1}`,
    credit,
    licence: img.license || "Licence not stated",
    thumbSrc: img.thumb_url,
    mediumSrc: img.medium_url,
    src: img.url,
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
    summary: api.summary,
    type: api.type ? humanize(api.type) : api.class_label,
    location: api.location,
    image: api.image ? toMedia(api.image, api.name, 0) : undefined,
  };
}

function toRelation(r: ApiRelation): RecordRelation {
  const linkable = r.target.linkable && !!r.target.id;
  return {
    predicate: r.predicate,
    label: r.label,
    direction: r.direction,
    target: {
      slug: linkable ? r.target.id : undefined,
      name: r.target.name,
      category: linkable ? category(r.target.category) : undefined,
      classLabel: r.target.class_label,
      image: r.target.image ? toMedia(r.target.image, r.target.name, 0) : undefined,
    },
  };
}

function fact(facts: ApiRecord["facts"], label: string): string {
  return facts.find((f) => f.label === label)?.value ?? "";
}

export function toRecord(api: ApiRecord): HeritageRecord {
  const card = toCard(api);
  const relations = api.relations.filter((r) => r.target.name).map(toRelation);
  const [lead, ...more] = api.paragraphs;

  // A tradition is a culture the record belongs to; it has no page of its own yet,
  // so it is shown as a tag, not a link.
  const themes: ThemeTag[] = relations
    .filter((r) => r.predicate === "has_religious_tradition" && r.direction === "out")
    .map((r) => ({ kind: "culture" as const, label: r.target.name }));

  const when = fact(api.facts, "Built") || fact(api.facts, "When") || fact(api.facts, "Born");
  const place =
    card.location ||
    relations.find((r) => r.direction === "out" && /location|place/i.test(r.predicate))?.target.name ||
    "";

  const catalogue: LabelledValue[] = [...api.facts];

  const linked = relations.flatMap((r) => (r.target.slug ? [r.target.slug] : []));

  return {
    ...card,
    wikidataId: api.wikidata_id ?? undefined,
    ontology: {
      classLabel: api.ontology.class_label,
      classIri: api.ontology.class_iri,
      crmLabel: api.ontology.crm_label,
      crmIri: api.ontology.crm_iri,
    },
    relations,
    coordinates: api.coordinates ?? undefined,
    citations: api.sources.map((s) => ({ name: s.name, citation: s.citation, url: s.url || undefined })),
    dataLicence: api.license || undefined,
    updatedAt: api.updated_at ?? undefined,
    transliteration: "",
    tagline: [card.type, place].filter(Boolean).join(" · "),
    period: when,
    origin: place,
    themes,
    significance: [],
    summary: lead ?? "",
    timeline: [],
    media: api.media.map((m, i) => toMedia(m, api.name, i)),
    people: [],
    reflections: [],
    essay:
      more.length > 0 ? { paragraphs: more, source: api.sources[0]?.name ?? "", keywords: [] } : undefined,
    sensitivity: [],
    didYouKnow: [],
    faq: [],
    catalogue,
    news: [],
    related: [...new Set(linked)],
    sources: api.sources.map((s) => [s.name, s.citation].filter(Boolean).join(": ")),
  };
}
