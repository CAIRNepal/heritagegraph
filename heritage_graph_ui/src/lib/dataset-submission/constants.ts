import type { SubmissionStatus } from "./types";

export const RESOURCE_NAMESPACE = "https://cair-nepal.org/heritagegraph/resource/";

/** Served from `public/samples/`; copy of the backend test fixture. */
export const SAMPLE_TTL_URL = "/samples/sample_bhaktapur.ttl";

/** Must match `settings.DATASET_ALLOWED_LICENCES`. */
export const LICENCES = [
  { label: "CC0 1.0 (public domain)", iri: "https://creativecommons.org/publicdomain/zero/1.0/" },
  { label: "CC BY 4.0", iri: "https://creativecommons.org/licenses/by/4.0/" },
  { label: "CC BY-SA 4.0", iri: "https://creativecommons.org/licenses/by-sa/4.0/" },
] as const;

/** Classes the public catalog supports (see DATASET_SUBMISSION_MAPPING.md). */
export const SUPPORTED_CLASSES = [
  "hg:ArchitecturalStructure",
  "hg:BuddhistMonument",
  "hg:Festival",
  "hg:Deity",
  "crm:E21_Person",
  "hg:Guthi",
  "hg:RitualEvent",
  "crm:E53_Place",
  "hg:ReligiousTradition",
  "hg:IconographicObject",
  "hg:HistoricalEvent",
] as const;

/** Status shown in words, never by colour alone. */
export const STATUS_LABELS: Record<SubmissionStatus, string> = {
  SUBMITTED: "Being checked",
  VALIDATION_FAILED: "Failed validation",
  PENDING_REVIEW: "Waiting for review",
  CHANGES_REQUESTED: "Changes requested",
  REJECTED: "Rejected",
  APPROVED: "Approved, import in progress",
  IMPORTED: "Published",
  IMPORT_FAILED: "Import failed",
};
