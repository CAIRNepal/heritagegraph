import { getPublicApiUrl } from "@/lib/api-base";
import { apiFetchJson } from "@/lib/api-client";
import type { ProfileTab } from "@/lib/return-trail";

export const PROFILE_PAGE_SIZE = 10;
/** The largest page some list endpoints return. */
const MAX_LIMIT = 100;

export const PROFILE_SORTS = { newest: "-created_at", oldest: "created_at", name: "name" } as const;
export type ProfileSort = keyof typeof PROFILE_SORTS;

export const STATUSES = [
  "draft",
  "pending_review",
  "accepted",
  "rejected",
  "pending_revision",
  "merged",
  "superseded",
] as const;
export const VERDICTS = ["accept", "accept_with_edits", "request_changes", "reject", "escalate"] as const;
export const ACTIVITY_TYPES = [
  "submitted",
  "accepted",
  "rejected",
  "revised",
  "commented",
  "escalated",
  "changes_requested",
  "flagged",
  "conflict_resolved",
] as const;

/** One row from any of the four endpoints; each fills the fields it has. */
export interface ProfileRow {
  created_at: string;
  entity_id?: string;
  entity_name?: string | null;
  // contributions
  name?: string;
  category?: string;
  status?: string;
  // reviews
  id?: string;
  verdict?: string;
  // comments and activity
  comment_id?: string;
  comment?: string | null;
  activity_id?: string;
  activity_type?: string;
  /** "dataset" for dataset-upload history (only the uploader and moderators see it). */
  kind?: "dataset";
  submission_id?: string;
  dataset_status_label?: string;
}

export interface ProfileListPage {
  count: number;
  results: ProfileRow[];
}

export interface ProfileListScope {
  userId: string;
  username: string;
  isOwn: boolean;
  signedIn: boolean;
  headers: HeadersInit;
}

export interface ProfileListQuery {
  tab: ProfileTab;
  page: number;
  pageSize?: number;
  search?: string;
  filter?: string;
  sort?: ProfileSort;
}

async function fetchPage(
  path: string,
  params: Record<string, string>,
  limit: number,
  offset: number,
  headers: HeadersInit,
  signal: AbortSignal,
): Promise<ProfileListPage> {
  const query = new URLSearchParams({ ...params, limit: String(limit), offset: String(offset) });
  const body = await apiFetchJson<Partial<ProfileListPage>>(`${getPublicApiUrl()}${path}?${query}`, {
    headers,
    signal,
  });
  const results = body.results ?? [];
  return { count: body.count ?? results.length, results };
}

type Feed = (limit: number, offset: number) => Promise<ProfileListPage>;

/** The first `wanted` rows of a feed, in as many requests as the page limit needs. */
async function firstRows(feed: Feed, wanted: number): Promise<ProfileListPage> {
  const page = await feed(Math.min(wanted, MAX_LIMIT), 0);
  const results = [...page.results];
  while (results.length < Math.min(wanted, page.count)) {
    const next = await feed(Math.min(wanted - results.length, MAX_LIMIT), results.length);
    if (next.results.length === 0) break;
    results.push(...next.results);
  }
  return { count: page.count, results };
}

/** Page through two newest-first feeds as if they were one list. */
export async function mergedPage(records: Feed, datasets: Feed, size: number, offset: number): Promise<ProfileListPage> {
  const [recordHead, datasetHead] = await Promise.all([
    records(size, offset),
    // Dataset history is extra: without it the record activity still shows.
    datasets(size, 0).catch(() => ({ count: 0, results: [] })),
  ]);
  if (datasetHead.count === 0) return recordHead;
  const wanted = offset + size;
  const [a, b] = await Promise.all([firstRows(records, wanted), firstRows(datasets, wanted)]);
  const rows = [...a.results, ...b.results].sort(
    (x, y) => new Date(y.created_at).getTime() - new Date(x.created_at).getTime(),
  );
  return { count: a.count + b.count, results: rows.slice(offset, wanted) };
}

export function loadProfileList(
  { tab, page, pageSize = PROFILE_PAGE_SIZE, search, filter, sort = "newest" }: ProfileListQuery,
  { userId, username, isOwn, signedIn, headers }: ProfileListScope,
  signal: AbortSignal,
): Promise<ProfileListPage> {
  const offset = (page - 1) * pageSize;
  const get = (path: string, params: Record<string, string>) =>
    fetchPage(path, params, pageSize, offset, headers, signal);
  const shared: Record<string, string> = {
    ordering: PROFILE_SORTS[sort],
    ...(search ? { search } : {}),
  };
  switch (tab) {
    case "contributions":
      return get("/data/api/cultural-entities/", {
        contributor: userId,
        // Without this the owner's own unpublished work is left out.
        ...(isOwn ? { all: "1" } : {}),
        ...(filter ? { status: filter } : {}),
        ...shared,
      });
    case "reviews":
      return get("/data/api/review-decisions-profile/", {
        reviewer: userId,
        ...(filter ? { verdict: filter } : {}),
        ...shared,
      });
    case "comments":
      return get("/data/api/comments/", { user_id: userId, ...shared });
    case "activity": {
      const records: Feed = (limit, from) =>
        fetchPage(
          "/data/api/activities/",
          { username, ...(filter ? { activity_type: filter } : {}) },
          limit,
          from,
          headers,
          signal,
        );
      const datasets: Feed = (limit, from) =>
        fetchPage(
          "/api/v1/data/dataset-submissions/activity/",
          { username, ...(filter ? { type: filter } : {}) },
          limit,
          from,
          headers,
          signal,
        );
      return signedIn ? mergedPage(records, datasets, pageSize, offset) : records(pageSize, offset);
    }
  }
}
