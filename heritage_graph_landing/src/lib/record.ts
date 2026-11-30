import type { CategoryKey } from "@/lib/api";
import { APP_URL, CATEGORIES } from "@/lib/config";

/** Ontology key per category slug: used by `related/` and the curator app's routes. */
const ONTOLOGY_KEY: Record<CategoryKey, string> = {
  monuments: "monument",
  festivals: "festival",
  deities: "deity",
  persons: "person",
  guthis: "guthi",
  rituals: "ritual",
};

export function isCategoryKey(value: string): value is CategoryKey {
  return CATEGORIES.some((c) => c.slug === value);
}

export function ontologyKey(resource: CategoryKey): string {
  return ONTOLOGY_KEY[resource];
}

/** Graph view in the curator app (route: /knowledge/[domain]/view/[id]/graph). */
export function graphViewUrl(resource: CategoryKey, id: string): string {
  return `${APP_URL}/knowledge/${ONTOLOGY_KEY[resource]}/view/${encodeURIComponent(id)}/graph`;
}

/** Long-form fields, rendered as paragraphs in this order. */
const NARRATIVE_FIELDS = [
  "description",
  "biography",
  "note",
  "route_description",
  "source_citation",
];

/**
 * Display fields per category (the model's own descriptive columns). An
 * allowlist, not a denylist: the record API also returns id-valued relation
 * fields and internal columns that must not surface as "facts".
 */
const FACT_FIELDS: Record<CategoryKey, string[]> = {
  monuments: ["monument_type", "construction_date", "location_name", "existence_status"],
  festivals: ["festival_type", "date", "duration", "location_name"],
  deities: ["religious_tradition", "alternate_names"],
  persons: ["aliases", "birth_date", "death_date", "occupation"],
  guthis: ["guthi_type", "location", "managed_structures"],
  rituals: [
    "ritual_type",
    "date",
    "recurrence_pattern",
    "lunar_date_tithi",
    "performed_by",
    "location_name",
    "start_place",
    "end_place",
  ],
};

export interface Fact {
  label: string;
  value: string;
}

export interface MediaItem {
  url: string;
  descriptionUrl?: string;
  license?: string;
  artist?: string;
}

export function labelize(key: string): string {
  const s = key.replace(/_/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function scalar(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    const parts = value.map(scalar).filter((v): v is string => v !== null);
    return parts.length ? parts.join(", ") : null;
  }
  return null;
}

export function recordName(record: Record<string, unknown>): string {
  return scalar(record.name) ?? scalar(record.title) ?? "Untitled record";
}

export function recordNarrative(record: Record<string, unknown>): Fact[] {
  return NARRATIVE_FIELDS.flatMap((key) => {
    const value = scalar(record[key]);
    return value ? [{ label: labelize(key), value }] : [];
  });
}

export function recordFacts(resource: CategoryKey, record: Record<string, unknown>): Fact[] {
  return FACT_FIELDS[resource]
    .filter((key) => key in record)
    .flatMap((key) => {
      const value = scalar(record[key]);
      return value ? [{ label: labelize(key), value }] : [];
    });
}

/** Names in other languages, excluding one that repeats the record name. */
export function recordLabels(record: Record<string, unknown>): Fact[] {
  const labels = record.labels;
  if (!labels || typeof labels !== "object" || Array.isArray(labels)) return [];
  const name = scalar(record.name);
  return Object.entries(labels as Record<string, unknown>).flatMap(([lang, v]) => {
    const value = scalar(v);
    return value && value !== name ? [{ label: `Name (${lang})`, value }] : [];
  });
}

export function recordMedia(record: Record<string, unknown>): MediaItem[] {
  if (!Array.isArray(record.media)) return [];
  return record.media.flatMap((m): MediaItem[] => {
    if (!m || typeof m !== "object") return [];
    const o = m as Record<string, unknown>;
    const url = scalar(o.url);
    if (!url || !/^https?:\/\//i.test(url)) return [];
    return [
      {
        url,
        descriptionUrl: scalar(o.descriptionUrl) ?? undefined,
        license: scalar(o.license) ?? undefined,
        artist: scalar(o.artist) ?? undefined,
      },
    ];
  });
}
