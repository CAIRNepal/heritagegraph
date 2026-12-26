import { dataApiPath } from "@/lib/api-paths";

import type { DatasetSubmission, UploadResult } from "./types";

export interface DatasetUploadInput {
  accessToken: string;
  file: File;
  title: string;
  description: string;
  institution: string;
  licence: string;
  /** ISO 3166-1 alpha-2 code of the records' country. */
  country?: string;
  rightsStatement: string;
  containsSensitive: boolean;
  /** Id of the failed/rejected submission this upload corrects. */
  resubmissionOf?: string;
  /** Called as the request body is sent; `loaded === total` once the server has it all. */
  onProgress?: (progress: UploadProgress) => void;
}

export interface UploadProgress {
  loaded: number;
  total: number;
}

export function isTurtleFilename(name: string): boolean {
  return name.toLowerCase().endsWith(".ttl");
}

/** Plain-language text for the API's machine error codes (validation runs inside the request). */
function friendlyMessage(code: string, details: unknown): string | null {
  const limit = (details as { limit_seconds?: unknown } | null)?.limit_seconds;
  switch (code) {
    case "validation_timeout":
      return (
        `Validation took longer than the ${typeof limit === "number" ? `${limit}-second ` : ""}limit, so the file was not saved. ` +
        "Large files are slow to check. Split the dataset into smaller .ttl files (a few MB each) and upload them one at a time."
      );
    case "too_many_triples":
      return "The file has more triples than one upload may contain. Split it into smaller .ttl files.";
    default:
      return null;
  }
}

/** Pull a human message out of the API's `{error, details}` body. */
function errorMessage(body: unknown, status: number): string {
  if (body && typeof body === "object") {
    const { error, details } = body as { error?: unknown; details?: unknown };
    if (typeof error === "string" && error) {
      const friendly = friendlyMessage(error, details);
      if (friendly) return friendly;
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

  if (input.country?.trim()) form.append("country", input.country.trim().toUpperCase());
  if (input.resubmissionOf) form.append("resubmission_of", input.resubmissionOf);

  // XMLHttpRequest rather than fetch: only it reports how much of the body has been sent.
  return new Promise<UploadResult>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${dataApiPath("dataset-submissions")}/`);
    // Content-Type is deliberately not set: the browser adds the multipart boundary.
    xhr.setRequestHeader("Authorization", `Bearer ${input.accessToken}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) input.onProgress?.({ loaded: e.loaded, total: e.total });
    };
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON: fall back to the status line */
      }
      if (xhr.status === 201) resolve({ kind: "success", submission: body as DatasetSubmission });
      else resolve({ kind: "error", status: xhr.status, message: errorMessage(body, xhr.status) });
    };
    const networkError = () =>
      resolve({
        kind: "network_error",
        message: "Could not reach the server. Check your connection and try again.",
      });
    xhr.onerror = networkError;
    xhr.onabort = networkError;
    xhr.send(form);
  });
}
