import { dataApiPath } from "@/lib/api-paths";

import type {
  DatasetSubmissionDetail,
  DatasetSubmissionListItem,
  ModerationActionResult,
} from "./types";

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

export interface ModerationQueue {
  items: DatasetSubmissionListItem[];
  count: number;
}

/** Moderator queue (oldest first, as the API orders it). Accepts plain or paginated responses. */
export async function fetchModerationQueue(accessToken: string): Promise<ModerationQueue> {
  const res = await fetch(`${dataApiPath("dataset-submissions", "queue")}/`, {
    headers: authHeaders(accessToken),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body: unknown = await res.json();
  const rows = Array.isArray(body) ? body : (body as { results?: unknown }).results;
  if (!Array.isArray(rows)) throw new Error("Unexpected response");
  const count = Array.isArray(body) ? rows.length : Number((body as { count?: unknown }).count ?? rows.length);
  return { items: rows as DatasetSubmissionListItem[], count };
}

async function postAction(
  accessToken: string,
  id: string,
  action: "approve" | "reject" | "retry-import",
  body: Record<string, unknown>,
): Promise<ModerationActionResult> {
  let res: Response;
  try {
    res = await fetch(`${dataApiPath("dataset-submissions", id, action)}/`, {
      method: "POST",
      headers: { ...authHeaders(accessToken), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    return { kind: "network_error" };
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (res.ok) return { kind: "ok", submission: data as DatasetSubmissionDetail };
  const obj = (data && typeof data === "object" ? data : {}) as { error?: unknown; details?: unknown; detail?: unknown };
  const code = typeof obj.error === "string" ? obj.error : "";
  const message =
    typeof obj.details === "string" ? obj.details : typeof obj.detail === "string" ? obj.detail : "";
  return { kind: "error", status: res.status, code, message, details: obj.details };
}

export function approveSubmission(accessToken: string, id: string, acknowledgedExisting: boolean) {
  return postAction(accessToken, id, "approve", { acknowledged_existing: acknowledgedExisting });
}

export function rejectSubmission(accessToken: string, id: string, reason: string) {
  return postAction(accessToken, id, "reject", { reason });
}

export function retryImport(accessToken: string, id: string) {
  return postAction(accessToken, id, "retry-import", {});
}
