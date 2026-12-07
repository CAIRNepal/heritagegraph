import type { ApiCard, ApiImage, ApiRecord } from "@/lib/catalog-api";
import { toCard, toRecord } from "@/lib/catalog-mapping";
import type { HeritageRecord, RecordCard } from "@/lib/heritage-record";

/**
 * Test fixtures shaped like the backend's public catalog payloads. They exist only
 * in tests; no page imports them.
 */

export function apiImage(over: Partial<ApiImage> = {}): ApiImage {
  return {
    url: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Temple.jpg/1920px-Temple.jpg",
    thumb_url: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Temple.jpg/500px-Temple.jpg",
    medium_url: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Temple.jpg/960px-Temple.jpg",
    file: "Temple.jpg",
    description_url: "https://commons.wikimedia.org/wiki/File:Temple.jpg",
    license: "CC BY-SA 4.0",
    license_url: "https://creativecommons.org/licenses/by-sa/4.0",
    artist: "A. Photographer",
    source: "Wikimedia Commons",
    ...over,
  };
}

export function apiCard(over: Partial<ApiCard> = {}): ApiCard {
  return {
    id: "Q380384",
    wikidata_id: "Q380384",
    category: "monuments",
    kind: "structure",
    class_label: "Architectural structure",
    name: "Pashupatinath Temple",
    name_ne: "पशुपतिनाथ मन्दिर",
    summary: "Hindu temple in Kathmandu.",
    type: "temple",
    location: "Kathmandu",
    image: apiImage(),
    ...over,
  };
}

export function apiRecord(over: Partial<ApiRecord> = {}): ApiRecord {
  return {
    ...apiCard(),
    labels: { en: "Pashupatinath Temple", ne: "पशुपतिनाथ मन्दिर" },
    paragraphs: ["Hindu temple in Kathmandu."],
    facts: [],
    coordinates: null,
    media: [],
    relations: [],
    sources: [
      {
        kind: "registered",
        id: "s1",
        name: "Wikidata",
        citation: "Wikidata Q380384, retrieved 2026-10-25, CC0 1.0.",
        url: "https://www.wikidata.org/",
        author: "",
        year: "",
        source_type: "Web Resource",
        language: "",
        licence: "CC0 1.0",
        status: "active",
        removed_at: null,
        removal_reason: "",
      },
    ],
    field_provenance: {},
    ontology: {
      class_label: "Architectural structure",
      class_iri: "https://cair-nepal.org/heritagegraph/ArchitecturalStructure",
      crm_label: "E22 Human-Made Object",
      crm_iri: "http://www.cidoc-crm.org/cidoc-crm/E22_Human-Made_Object",
    },
    external_ids: { wikidata: "https://www.wikidata.org/wiki/Q380384" },
    license: "Record data: CC BY 4.0 (CAIR-Nepal). Images carry their own licences.",
    access_tier: "public",
    updated_at: "2026-10-25T10:00:00Z",
    canonical: true,
    ...over,
  };
}

/** A mapped card, with overrides applied to the API payload. */
export function makeCard(over: Partial<ApiCard> = {}): RecordCard {
  return toCard(apiCard(over));
}

/** A mapped record, with overrides applied to the API payload. */
export function makeRecord(over: Partial<ApiRecord> = {}): HeritageRecord {
  return toRecord(apiRecord(over));
}
