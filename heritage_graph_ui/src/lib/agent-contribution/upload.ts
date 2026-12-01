import { dataApiPath } from "@/lib/api-paths";
import { BUNDLE_UPLOAD_PATH_SEGMENTS } from "./constants";
import type {
  BundleUploadConflictBody,
  BundleUploadErrorBody,
  BundleUploadResult,
  BundleUploadSuccess,
} from "./types";
import { baseName } from "./validate";

export interface BundleUploadInput {
  accessToken: string;
  files: File[];
  license: string;
  title?: string;
}

export function bundleUploadUrl(): string {
  return `${dataApiPath(...BUNDLE_UPLOAD_PATH_SEGMENTS)}/`;
}

export async function uploadBundle({
  accessToken,
  files,
  license,
  title,
}: BundleUploadInput): Promise<BundleUploadResult> {
  const form = new FormData();
  for (const f of files) form.append("files", f, baseName(f));
  form.append("license", license);
  form.append("confirm_rights", "true");
  form.append("confirm_reviewed", "true");
  form.append("confirm_sensitivity", "true");
  if (title?.trim()) form.append("title", title.trim());

  // Content-Type is deliberately not set: the browser adds the multipart boundary.
  const res = await fetch(bundleUploadUrl(), {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form,
  });

  const body: unknown = await res.json().catch(() => null);
  if (res.status === 201) {
    return { kind: "success", data: body as BundleUploadSuccess };
  }
  if (res.status === 400) {
    const errors = (body as BundleUploadErrorBody | null)?.errors;
    return { kind: "invalid", errors: Array.isArray(errors) ? errors : [] };
  }
  if (res.status === 409) {
    const b = (body as BundleUploadConflictBody | null) ?? {};
    return { kind: "conflict", detail: b.detail, existingProjectId: b.existing_project_id };
  }
  if (res.status === 401) return { kind: "unauthorized" };
  if (res.status === 403) return { kind: "forbidden" };
  if (res.status === 429) return { kind: "rate_limited" };
  return { kind: "failed", status: res.status };
}
