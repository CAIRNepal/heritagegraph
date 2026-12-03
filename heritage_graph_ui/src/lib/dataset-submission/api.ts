import { dataApiPath } from "@/lib/api-paths";

import type { DatasetSubmissionDetail, DatasetSubmissionListItem } from "./types";

function authHeaders(accessToken: string): HeadersInit {
  return { Authorization: `Bearer ${accessToken}` };
}

/** The contributor's own submissions, newest first. Accepts plain or paginated responses. */
export async function fetchMySubmissions(accessToken: string): Promise<DatasetSubmissionListItem[]> {
  const res = await fetch(`${dataApiPath("dataset-submissions")}/`, { headers: authHeaders(accessToken) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body: unknown = await res.json();
  const rows = Array.isArray(body) ? body : (body as { results?: unknown }).results;
  if (!Array.isArray(rows)) throw new Error("Unexpected response");
  return [...(rows as DatasetSubmissionListItem[])].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );
}

export async function fetchSubmission(accessToken: string, id: string): Promise<DatasetSubmissionDetail> {
  const res = await fetch(`${dataApiPath("dataset-submissions", id)}/`, { headers: authHeaders(accessToken) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as DatasetSubmissionDetail;
}

/** Download the original file. The API needs the bearer header, so a plain link will not work. */
export async function downloadOriginal(accessToken: string, id: string, filename: string): Promise<void> {
  const res = await fetch(`${dataApiPath("dataset-submissions", id, "download")}/`, {
    headers: authHeaders(accessToken),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}
