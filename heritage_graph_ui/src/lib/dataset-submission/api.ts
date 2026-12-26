import { dataApiPath } from "@/lib/api-paths";

import type {
  DatasetSubmissionDetail,
  DatasetSubmissionListItem,
  ModerationActionResult,
  ReviewComment,
  SubmissionAttachment,
  WithdrawalRequest,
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

/** The API needs the bearer header, so a plain link will not work. */
async function saveFile(accessToken: string, url_: string, filename: string): Promise<void> {
  const res = await fetch(url_, { headers: authHeaders(accessToken) });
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

/** Download the original file. */
export function downloadOriginal(accessToken: string, id: string, filename: string): Promise<void> {
  return saveFile(accessToken, `${dataApiPath("dataset-submissions", id, "download")}/`, filename);
}

export function downloadAttachment(accessToken: string, id: string, file: SubmissionAttachment): Promise<void> {
  return saveFile(
    accessToken,
    `${dataApiPath("dataset-submissions", id, "attachments", file.name)}/`,
    file.filename,
  );
}

/** A contributor sees their own requests; a moderator sees those waiting for a decision. */
export async function fetchWithdrawals(accessToken: string): Promise<WithdrawalRequest[]> {
  const res = await fetch(`${dataApiPath("dataset-submissions", "withdrawals")}/`, {
    headers: authHeaders(accessToken),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body: unknown = await res.json();
  const rows = Array.isArray(body) ? body : (body as { results?: unknown }).results;
  if (!Array.isArray(rows)) throw new Error("Unexpected response");
  return rows as WithdrawalRequest[];
}

async function postJson<T>(accessToken: string, url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { ...authHeaders(accessToken), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export function requestWithdrawal(accessToken: string, id: string, reason: string) {
  return postJson<WithdrawalRequest>(accessToken, `${dataApiPath("dataset-submissions", id, "withdrawal")}/`, {
    reason,
  });
}

export function decideWithdrawal(accessToken: string, requestId: string, decision: "approve" | "refuse", note: string) {
  return postJson<WithdrawalRequest>(
    accessToken,
    `${dataApiPath("dataset-submissions", "withdrawals")}/${requestId}/decide/`,
    { decision, note },
  );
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
  action: "approve" | "reject" | "request-changes" | "retry-import",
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

export function requestChanges(accessToken: string, id: string, note: string, comments: ReviewComment[] = []) {
  return postAction(accessToken, id, "request-changes", comments.length ? { note, comments } : { note });
}

export function retryImport(accessToken: string, id: string) {
  return postAction(accessToken, id, "retry-import", {});
}
