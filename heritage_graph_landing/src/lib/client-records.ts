import type { HeritageCategory, RecordCard } from "@/lib/heritage-record";

/** Browser-side reads. They go through this site's route handlers, never straight to the backend. */

async function getCards(url: string, signal?: AbortSignal): Promise<RecordCard[]> {
  const res = await fetch(url, { headers: { Accept: "application/json" }, signal });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  const body = (await res.json()) as { results?: RecordCard[] };
  return body.results ?? [];
}

export function fetchSuggestions(
  query: string,
  category?: HeritageCategory,
  signal?: AbortSignal,
): Promise<RecordCard[]> {
  const params = new URLSearchParams({ q: query });
  if (category) params.set("category", category);
  return getCards(`/api/suggest?${params}`, signal);
}

export function fetchCards(ids: string[], signal?: AbortSignal): Promise<RecordCard[]> {
  if (ids.length === 0) return Promise.resolve([]);
  return getCards(`/api/cards?ids=${encodeURIComponent(ids.join(","))}`, signal);
}
