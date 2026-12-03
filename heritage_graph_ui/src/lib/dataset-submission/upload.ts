import { dataApiPath } from "@/lib/api-paths";

import type { DatasetSubmission, UploadResult } from "./types";

export interface DatasetUploadInput {
  accessToken: string;
  file: File;
  title: string;
  description: string;
  institution: string;
  licence: string;
  rightsStatement: string;
  containsSensitive: boolean;
  /** Id of the failed/rejected submission this upload corrects. */
  resubmissionOf?: string;
}

export function isTurtleFilename(name: string): boolean {
  return name.toLowerCase().endsWith(".ttl");
}

/** Pull a human message out of the API's `{error, details}` body. */
function errorMessage(body: unknown, status: number): string {
  if (body && typeof body === "object") {
    const { error, details } = body as { error?: unknown; details?: unknown };
    if (typeof error === "string" && error) {
      const detailText =
        details && typeof details === "object"
          ? Object.values(details as Record<string, unknown>)
              .flat()
              .filter((v): v is string => typeof v === "string")
              .join(" ")
          : "";
      return detailText && !error.includes(detailText) ? `${error} ${detailText}` : error;
    }
    const detail = (body as { detail?: unknown }).detail;
    if (typeof detail === "string") return detail;
  }
  return `Upload failed (HTTP ${status}).`;
}

export async function uploadDatasetSubmission(input: DatasetUploadInput): Promise<UploadResult> {
  const form = new FormData();
  form.append("file", input.file, input.file.name);
  form.append("title", input.title.trim());
  form.append("description", input.description.trim());
  form.append("institution", input.institution.trim());
  form.append("licence", input.licence);
  form.append("rights_statement", input.rightsStatement.trim());
  form.append("contains_sensitive", input.containsSensitive ? "true" : "false");

  if (input.resubmissionOf) form.append("resubmission_of", input.resubmissionOf);

  try {
    // Content-Type is deliberately not set: the browser adds the multipart boundary.
    const res = await fetch(`${dataApiPath("dataset-submissions")}/`, {
      method: "POST",
      headers: { Authorization: `Bearer ${input.accessToken}` },
      body: form,
    });
    const body: unknown = await res.json().catch(() => null);
    if (res.status === 201) return { kind: "success", submission: body as DatasetSubmission };
    return { kind: "error", status: res.status, message: errorMessage(body, res.status) };
  } catch {
    return {
      kind: "network_error",
      message: "Could not reach the server. Check your connection and try again.",
    };
  }
}
