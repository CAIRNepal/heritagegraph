/** Response and request shapes for POST .../projects/bundle-upload/. */

export interface BundleUploadSuccess {
  project_id: string;
  project_slug: string;
  bundle_id: string;
  status: "in_review";
  summary?: Record<string, unknown>;
}

export interface BundleUploadError {
  code: string;
  message: string;
  file?: string;
}

export interface BundleUploadErrorBody {
  errors: BundleUploadError[];
}

export interface BundleUploadConflictBody {
  detail?: string;
  existing_project_id?: string;
}

export type BundleUploadResult =
  | { kind: "success"; data: BundleUploadSuccess }
  | { kind: "invalid"; errors: BundleUploadError[] }
  | { kind: "conflict"; detail?: string; existingProjectId?: string }
  | { kind: "unauthorized" }
  | { kind: "forbidden" }
  | { kind: "rate_limited" }
  | { kind: "failed"; status: number };
