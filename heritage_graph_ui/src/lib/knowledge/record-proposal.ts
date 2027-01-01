import type { OntologyClass } from "@/lib/ontology";
import { cidocRecordFromRevision } from "@/lib/knowledge/cultural-entity-view-href";

/** One plain-value field a contributor can change without the full record form. */
export interface ProposalField {
  key: string;
  label: string;
  help?: string;
  multiline: boolean;
  options?: readonly { readonly value: string; readonly label: string }[];
}

export type ProposalValues = Record<string, string>;

/** Keys that describe the workflow or the row, never the heritage itself. */
const SYSTEM_KEYS = new Set([
  "id",
  "status",
  "canonical_status",
  "contributor",
  "created_at",
  "updated_at",
  "entity_id",
  "cultural_entity_id",
  "access_tier",
  "source",
]);

const LONG_TEXT = new Set(["note", "description", "route_description"]);
const EDITABLE_TYPES = new Set(["text", "textarea", "select", "date", "url"]);

export function isSystemKey(key: string): boolean {
  return key.startsWith("_") || SYSTEM_KEYS.has(key);
}

interface RevisionLike {
  revision_number?: number;
  data?: unknown;
}

/** Content of the newest revision: what a fork copies and a revision builds on. */
export function latestRevisionData(record: Record<string, unknown>): Record<string, unknown> {
  const revisions = Array.isArray(record.revisions) ? (record.revisions as RevisionLike[]) : [];
  const newest = revisions.reduce<RevisionLike | null>(
    (best, r) => (!best || (r.revision_number ?? 0) > (best.revision_number ?? 0) ? r : best),
    null,
  );
  const data = (newest ?? (record.current_revision as RevisionLike | null))?.data;
  return data && typeof data === "object" && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : {};
}

/** The typed record (deity, structure, ...) behind a contribution, if there is one. */
export function typedRecord(record: Record<string, unknown>): { domain: string; pk: string } | null {
  return cidocRecordFromRevision({ data: latestRevisionData(record) });
}

/**
 * The facts worth showing for a contribution: the plain values in its newest
 * revision, without workflow keys, links that only carry an id, or blanks.
 */
export function displayFacts(record: Record<string, unknown>): Record<string, unknown> {
  const merged: Record<string, unknown> = {
    description: record.description,
    ...latestRevisionData(record),
  };
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(merged)) {
    if (isSystemKey(key) || key === "name" || value === "" || value == null) continue;
    if (typeof value === "object" && !(Array.isArray(value) && value.every((v) => typeof v === "string"))) {
      continue;
    }
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
}

/**
 * Plain fields that can be changed inline. A typed record offers only keys its
 * revision carries, so nothing is collected that acceptance would drop.
 */
export function proposalFields(
  cls: OntologyClass | null | undefined,
  data: Record<string, unknown>,
  sourceLabel: string,
): ProposalField[] {
  const typed = "_cidoc_model" in data;
  const fields: ProposalField[] = [];
  for (const f of [...(cls?.fields ?? [])].sort((a, b) => (a.order ?? 99) - (b.order ?? 99))) {
    if (!EDITABLE_TYPES.has(f.type) || isSystemKey(f.key) || f.key === "source_citation") continue;
    if (typed && !(f.key in data)) continue;
    const value = data[f.key];
    if (value != null && typeof value !== "string") continue;
    fields.push({
      key: f.key,
      label: f.label,
      help: f.description || undefined,
      multiline: LONG_TEXT.has(f.key),
      options: f.type === "select" ? f.options : undefined,
    });
  }
  if (!typed || "source_citation" in data) {
    fields.push({ key: "source_citation", label: sourceLabel, multiline: true });
  }
  return fields;
}

export function proposalValues(
  fields: ProposalField[],
  data: Record<string, unknown>,
): ProposalValues {
  return Object.fromEntries(
    fields.map((f) => [f.key, typeof data[f.key] === "string" ? (data[f.key] as string) : ""]),
  );
}

/** Only what differs from the original, ignoring surrounding whitespace. */
export function proposalChanges(before: ProposalValues, after: ProposalValues): ProposalValues {
  const out: ProposalValues = {};
  for (const [key, value] of Object.entries(after)) {
    if (value.trim() !== (before[key] ?? "").trim()) out[key] = value.trim();
  }
  return out;
}
