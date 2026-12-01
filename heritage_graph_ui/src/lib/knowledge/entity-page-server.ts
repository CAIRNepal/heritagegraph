import { cookies } from "next/headers";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getInternalBackendUrl } from "@/lib/api-base";
import { generatedOntologyRegistry } from "@/lib/ontology/registry.generated";
import { cidocResourceFromApiEndpoint } from "@/lib/knowledge/cidoc-api-path";
import type { EntityPagePayload } from "@/components/knowledge/entity-page/types";

export type EntityPageResult =
  | { kind: "page"; page: EntityPagePayload }
  | { kind: "not-found" }
  /** The domain has no page action (not a CIDOC resource): keep the workspace view. */
  | { kind: "unsupported" };

/**
 * Fetch the entity page for the current viewer.
 *
 * The response is viewer-specific, so the fetch is `no-store` (the Next data cache
 * can never hand one viewer's page to another) and carries the viewer's own
 * credentials: the session bearer token and the request cookies.
 */
export async function fetchEntityPage(domain: string, id: string): Promise<EntityPageResult> {
  const cls = (
    generatedOntologyRegistry as unknown as {
      classes?: Record<string, { apiEndpoint?: string }>;
    }
  ).classes?.[domain];
  const resource = cls?.apiEndpoint ? cidocResourceFromApiEndpoint(cls.apiEndpoint) : null;
  if (!resource) return { kind: "unsupported" };

  const session = (await getServerSession(authOptions)) as { accessToken?: string } | null;
  const cookieHeader = (await cookies()).toString();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (session?.accessToken) headers.Authorization = `Bearer ${session.accessToken}`;
  if (cookieHeader) headers.Cookie = cookieHeader;

  const url = `${getInternalBackendUrl()}/api/v1/cidoc/${resource}/${encodeURIComponent(id)}/page/`;
  const res = await fetch(url, { cache: "no-store", headers });
  if (res.status === 404) return { kind: "not-found" };
  if (!res.ok) throw new Error(`Entity page request failed (${res.status})`);
  return { kind: "page", page: (await res.json()) as EntityPagePayload };
}
