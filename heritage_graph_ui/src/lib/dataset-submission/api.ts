import { toListPage, type ListPage } from "@/hooks/use-paged-list";
import { dataApiPath } from "@/lib/api-paths";
import { limitOffsetSearchParams } from "@/lib/drf-pagination";

import type {
  DatasetSubmissionDetail,
  DatasetSubmissionListItem,
  ModerationActionResult,
  ModerationQueueItem,
  ReviewComment,
  SubmissionAttachment,
  WithdrawalRequest,
} from "./types";

function authHeaders(accessToken: string): HeadersInit {
  return { Authorization: `Bearer ${accessToken}` };
}

async function getList<T>(accessToken: string, url: string): Promise<ListPage<T>> {
  const res = await fetch(url, { headers: authHeaders(accessToken) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as T[] | { results?: T[]; count?: number };
  if (!Array.isArray(body) && !Array.isArray(body?.results)) throw new Error("Unexpected response");
  return toListPage(body);
}

export interface ListQuery {
  page: number;
  pageSize: number;
  search?: string;
  status?: string;
}

function listUrl(path: string, { page, pageSize, search, status }: ListQuery): string {
  return `${path}/?${limitOffsetSearchParams(page, pageSize, { search, status })}`;
}

/** One page of the contributor's own submissions, newest first. */
export function fetchMySubmissions(
  accessToken: string,
  query: ListQuery,
): Promise<ListPage<DatasetSubmissionListItem>> {
  return getList(accessToken, listUrl(dataApiPath("dataset-submissions"), query));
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
  return (await fetchWithdrawalsPage(accessToken, { page: 1, pageSize: 100 })).results;
}

export function fetchWithdrawalsPage(accessToken: string, query: ListQuery): Promise<ListPage<WithdrawalRequest>> {
  return getList(accessToken, listUrl(dataApiPath("dataset-submissions", "withdrawals"), query));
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

/** One page of the moderator queue, oldest first. */
export function fetchModerationQueue(
  accessToken: string,
  query: ListQuery,
): Promise<ListPage<ModerationQueueItem>> {
  return getList(accessToken, listUrl(dataApiPath("dataset-submissions", "queue"), query));
}

/** Every queue row matching the filters, across all pages. */
export async function fetchWholeModerationQueue(
  accessToken: string,
  filters: Pick<ListQuery, "search" | "status">,
): Promise<ModerationQueueItem[]> {
  const pageSize = 100;
  const rows: ModerationQueueItem[] = [];
  for (let page = 1; ; page += 1) {
    const { results, count } = await fetchModerationQueue(accessToken, { ...filters, page, pageSize });
    rows.push(...results);
    if (results.length === 0 || rows.length >= count) return rows;
  }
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
