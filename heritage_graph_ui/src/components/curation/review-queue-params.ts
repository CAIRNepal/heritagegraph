/**
 * The review queue's filters live in the URL of both the workspace and the
 * record page, so "next" and "back" always mean the queue the reviewer chose.
 */

export const PAGE_SIZE = 20;

export const QUEUES = ["all", "new_claims", "conflicts", "flagged", "expiring"] as const;
export type Queue = (typeof QUEUES)[number];

export const SORTS = {
  priority: "-triage_priority",
  oldest: "created_at",
  newest: "-created_at",
  updated: "-updated_at",
} as const;
export type Sort = keyof typeof SORTS;

export interface QueueView {
  queue: Queue;
  sort: Sort;
  search: string;
  page: number;
}

interface ReadableParams {
  get(name: string): string | null;
}

function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

export function readQueueView(params: ReadableParams): QueueView {
  return {
    queue: oneOf(params.get("queue_type"), QUEUES, "all"),
    sort: oneOf(params.get("sort"), Object.keys(SORTS) as Sort[], "priority"),
    search: (params.get("search") ?? "").trim(),
    page: Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1),
  };
}

/** What the API needs to return the same rows in the same order. */
export function queueApiQuery({ queue, sort, search }: QueueView): URLSearchParams {
  const query = new URLSearchParams({ ordering: SORTS[sort] });
  if (queue !== "all") query.set("queue_type", queue);
  if (search) query.set("search", search);
  return query;
}

/** `queue_type` is always written: it marks a record opened from the workspace. */
export function recordHref(entityId: string, view: QueueView): string {
  const query = new URLSearchParams({ queue_type: view.queue });
  if (view.sort !== "priority") query.set("sort", view.sort);
  if (view.search) query.set("search", view.search);
  return `/curation/review/${entityId}?${query}`;
}

/** The workspace at the same filters, with `record` selected on its own page. */
export function queueHref(view: QueueView, record?: string, position?: number | null): string {
  const query = new URLSearchParams();
  if (view.queue !== "all") query.set("queue_type", view.queue);
  if (view.sort !== "priority") query.set("sort", view.sort);
  if (view.search) query.set("search", view.search);
  const page = position ? Math.ceil(position / PAGE_SIZE) : 1;
  if (page > 1) query.set("page", String(page));
  if (record) query.set("record", record);
  const qs = query.toString();
  return qs ? `/review?${qs}` : "/review";
}
