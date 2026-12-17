import { dataApiPath } from "@/lib/api-paths";
import { apiFetchJson } from "@/lib/api-client";
import type {
  ContributionKind,
  MyWorkDetail,
  MyWorkPage,
} from "@/lib/types/contribution";

function authHeaders(token: string): HeadersInit {
  return { Authorization: `Bearer ${token}` };
}

/** One page of the signed-in contributor's own work, newest first. */
export function fetchMyWork(
  token: string,
  opts: { cursor?: string | null; limit?: number } = {},
): Promise<MyWorkPage> {
  const qs = new URLSearchParams();
  if (opts.limit) qs.set("limit", String(opts.limit));
  if (opts.cursor) qs.set("cursor", opts.cursor);
  const suffix = qs.size > 0 ? `?${qs.toString()}` : "";
  return apiFetchJson<MyWorkPage>(`${dataApiPath("my-work")}/${suffix}`, {
    headers: authHeaders(token),
  });
}

/** One contribution with its timeline. A missing or someone else's item is a 404. */
export function fetchMyWorkItem(
  token: string,
  kind: ContributionKind,
  id: string,
): Promise<MyWorkDetail> {
  return apiFetchJson<MyWorkDetail>(
    `${dataApiPath("my-work", kind, encodeURIComponent(id))}/`,
    { headers: authHeaders(token) },
  );
}
