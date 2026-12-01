import { NextResponse } from 'next/server';

import heritageData from '@/data/heritage-demo.json';
import { getInternalBackendUrl } from '@/lib/api-base';
import { buildKgExtension } from '@/lib/heritage-museum/kg-extension';
import type { KgGraphResponse } from '@/lib/kg-graph';

// Never cached: the record-level extension must reflect the backend's current
// publication policy, so an unpublished record disappears on the next request.
export const dynamic = 'force-dynamic';

const EXTENSION_PATH = '/api/v1/cidoc/kg/graph/?scope=reviewed&include_lux=none';
const TIMEOUT_MS = 8000;

/**
 * The curated corpus (hand-made, public-source, bundled) plus the records of the
 * reviewed public knowledge graph, fetched live from the backend. If the backend
 * is unreachable or answers with an error the curated corpus is served alone.
 */
export async function GET() {
  let extension: ReturnType<typeof buildKgExtension> | null = null;
  try {
    const res = await fetch(`${getInternalBackendUrl()}${EXTENSION_PATH}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) {
      extension = buildKgExtension((await res.json()) as KgGraphResponse, heritageData['@graph']);
    }
  } catch {
    extension = null; // degrade to the curated corpus
  }
  return NextResponse.json(
    {
      _provenance: { ...heritageData._provenance, extension: extension?._provenance ?? null },
      '@graph': [...heritageData['@graph'], ...(extension?.['@graph'] ?? [])],
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
