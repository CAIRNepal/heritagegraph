/** Mirrors the dataset-submissions API (heritage_graph/apps/dataset_submissions). */

export type SubmissionStatus =
  | "SUBMITTED"
  | "VALIDATION_FAILED"
  | "PENDING_REVIEW"
  | "REJECTED"
  | "APPROVED"
  | "IMPORTED"
  | "IMPORT_FAILED";

export interface ShaclViolation {
  focus_node: string | null;
  path: string | null;
  message: string;
  severity: string;
  value: string | null;
}

export interface NamespaceError {
  subject: string;
  message: string;
}

/** Entries may be bare IRIs or objects, depending on the backend version. */
export type ExistingSubject = string | { subject?: string; iri?: string; [key: string]: unknown };

export interface ValidationReportData {
  conforms: boolean;
  parse: { ok: boolean; error: string | null; line: number | null };
  counts: { triples: number; subjects: number };
  shacl: { violations: ShaclViolation[] };
  namespace_errors: NamespaceError[];
  existing_subjects: ExistingSubject[];
  catalog_preview: unknown[];
  generated_at: string | null;
}

export interface DatasetSubmission {
  id: string;
  title: string;
  institution?: string;
  licence?: string;
  status: SubmissionStatus;
  triple_count?: number;
  subject_count?: number;
  validation_report: ValidationReportData;
  [key: string]: unknown;
}

export type UploadResult =
  | { kind: "success"; submission: DatasetSubmission }
  | { kind: "error"; status: number; message: string }
  | { kind: "network_error"; message: string };
