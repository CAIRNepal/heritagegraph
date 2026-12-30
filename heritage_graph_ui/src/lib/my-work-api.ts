import { dataApiPath } from "@/lib/api-paths";
import { apiFetchJson } from "@/lib/api-client";
import { limitOffsetSearchParams } from "@/lib/drf-pagination";
import type {
  ContributionKind,
  MyWorkDetail,
  MyWorkPage,
} from "@/lib/types/contribution";

function authHeaders(token: string): HeadersInit {
  return { Authorization: `Bearer ${token}` };
}

/** One numbered page of the signed-in contributor's own work, newest first. */
export function fetchMyWork(
  token: string,
  opts: { page: number; pageSize: number; stages?: readonly string[]; search?: string },
): Promise<MyWorkPage> {
  const qs = limitOffsetSearchParams(opts.page, opts.pageSize, {
    stage: opts.stages?.join(","),
    search: opts.search,
  });
  return apiFetchJson<MyWorkPage>(`${dataApiPath("my-work")}/?${qs}`, {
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
