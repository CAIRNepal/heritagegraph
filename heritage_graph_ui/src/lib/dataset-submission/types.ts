/** Mirrors the dataset-submissions API (heritage_graph/apps/dataset_submissions). */

export type SubmissionStatus =
  | "SUBMITTED"
  | "VALIDATION_FAILED"
  | "PENDING_REVIEW"
  | "CHANGES_REQUESTED"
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

export interface ReviewComment {
  subject: string;
  property: string;
  comment: string;
}

export type AttachmentName = "review_summary" | "evidence" | "rights";

export interface SubmissionAttachment {
  name: AttachmentName;
  filename: string;
  size: number;
}

export interface WithdrawalRequest {
  id: string;
  submission: string;
  submission_title: string;
  reason: string;
  status: "pending" | "approved" | "refused";
  decision_note: string;
  created_at: string;
}

export interface NamespaceError {
  subject: string;
  message: string;
}

/** Entries may be bare IRIs or objects, depending on the backend version. */
export type ExistingSubject = string | { subject?: string; iri?: string; [key: string]: unknown };

export interface CatalogPreviewEntry {
  iri: string;
  key: string;
  label: string;
  action: "create" | "update";
}

export interface ExistingCheck {
  ok: boolean;
  error: string | null;
}

export interface ValidationReportData {
  conforms: boolean;
  parse: { ok: boolean; error: string | null; line: number | null };
  counts: { triples: number; subjects: number };
  /** Triples the import will not put in the graph. Absent from reports made before this was counted. */
  left_out_triples?: number;
  shacl: { violations: ShaclViolation[] };
  namespace_errors: NamespaceError[];
  existing_subjects: ExistingSubject[];
  existing_check?: ExistingCheck;
  catalog_preview: CatalogPreviewEntry[];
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

export interface SubmissionEvent {
  id: string;
  from_status: SubmissionStatus | "";
  to_status: SubmissionStatus;
  /** Username, or null for system actions. */
  actor: string | null;
  note: string;
  created_at: string;
}

export interface DatasetSubmissionListItem {
  id: string;
  title: string;
  status: SubmissionStatus;
  created_at: string;
  institution?: string;
  contributor?: string;
  subject_count?: number;
  triple_count?: number;
}

/** A moderator queue row: the list item plus what decides whether it can be approved. */
export interface ModerationQueueItem extends DatasetSubmissionListItem {
  contains_sensitive?: boolean;
  /** Uploaded by the signed-in moderator, who may not approve it. */
  is_own?: boolean;
  existing_count?: number;
  needs_acknowledgement?: boolean;
}

export interface DatasetSubmissionDetail extends DatasetSubmission {
  review_comments?: ReviewComment[];
  attachments?: SubmissionAttachment[];
  description: string;
  institution: string;
  /** ISO 3166-1 alpha-2 code; empty when the uploader gave none. */
  country?: string;
  licence: string;
  rights_statement: string;
  contains_sensitive: boolean;
  created_at: string;
  rejection_reason: string;
  graph_iri: string;
  resubmission_of: string | null;
  events: SubmissionEvent[];
}

export type UploadResult =
  | { kind: "success"; submission: DatasetSubmission }
  | { kind: "error"; status: number; message: string }
  | { kind: "network_error"; message: string };

/** Outcome of a moderator action (approve / reject / retry-import). */
export type ModerationActionResult =
  | { kind: "ok"; submission: DatasetSubmissionDetail }
  | { kind: "error"; status: number; code: string; message: string; details: unknown }
  | { kind: "network_error" };
