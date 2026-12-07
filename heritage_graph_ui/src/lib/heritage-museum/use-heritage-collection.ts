'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';

import type { GraphData } from '@/app/(site)/heritage-museum/heritage-data';
import { getPublicApiUrl, isPublicApiUrlConfigured } from '@/lib/api-base';
import { attachRelations, kgToGraphData } from '@/lib/heritage-museum/live-graph';
import { fetchKgGraph, type KgGraphResponse } from '@/lib/kg-graph';
import { datasetMetaFromKgResponse, type DatasetMeta } from '@/lib/provenance';

export type LiveError = 'unconfigured' | 'notfound' | 'timeout' | 'live';

export const API_BASE = getPublicApiUrl();
/** Give up on the live graph after this long and say so, rather than spin forever. */
const LIVE_TIMEOUT_MS = 20_000;

/**
 * The heritage collection the museum and the atlas both show: the live,
 * reviewed knowledge graph, read from the backend's policy-enforced API.
 *
 * It loads curated records first, then Yale LUX links in the background,
 * merged only if they add anything. Both come from the backend's shared cache,
 * so neither is rebuilt per visit. A failure is shown, with retry; the museum
 * never substitutes a bundled sample for the real collection.
 */
export function useHeritageCollection() {
  const { data: session } = useSession();

  const [unmapped, setUnmapped] = useState(0);

  const [liveGraph, setLiveGraph] = useState<GraphData | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<LiveError | null>(null);
  const [datasetMeta, setDatasetMeta] = useState<DatasetMeta | null>(null);
  const liveAbortRef = useRef<AbortController | null>(null);
  /** A curated-graph request is running (guards against a second, duplicate one). */
  const liveInFlightRef = useRef(false);

  const applyLiveResponse = useCallback((resp: KgGraphResponse) => {
    const { nodes, links, unmapped: hidden } = kgToGraphData(resp);
    if (hidden > 0) console.warn(`heritage collection: ${hidden} live records have no museum NodeType and are not drawn.`);
    setDatasetMeta(datasetMetaFromKgResponse(resp, API_BASE));
    attachRelations(nodes, links);
    setUnmapped(hidden);
    setLiveGraph({ nodes, links });
  }, []);

  const loadLive = useCallback(async () => {
    if (!API_BASE || !isPublicApiUrlConfigured()) {
      console.error('heritage collection: NEXT_PUBLIC_API_URL is not set, so the live graph cannot load.');
      setLiveError('unconfigured');
      setLiveLoading(false);
      return;
    }
    liveAbortRef.current?.abort();
    const ctrl = new AbortController();
    liveAbortRef.current = ctrl;
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, LIVE_TIMEOUT_MS);
    liveInFlightRef.current = true;
    setLiveLoading(true);
    setLiveError(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const token = (session as any)?.accessToken as string | undefined;
    try {
      applyLiveResponse(await fetchKgGraph(API_BASE, token, { includeLux: 'none', signal: ctrl.signal }));
    } catch (err) {
      if (ctrl.signal.aborted && !timedOut) return; // superseded by a newer load
      const msg = err instanceof Error ? err.message : '';
      if (timedOut) {
        setLiveError('timeout');
      } else if (/\b404\b/.test(msg)) {
        console.error(`heritage collection: ${API_BASE}/api/v1/cidoc/kg/graph/ returned 404. Check NEXT_PUBLIC_API_URL (baked in at build time).`);
        setLiveError('notfound');
      } else {
        console.error('heritage collection: live graph failed to load', err);
        setLiveError('live');
      }
      return;
    } finally {
      window.clearTimeout(timer);
      if (liveAbortRef.current === ctrl) {
        liveInFlightRef.current = false;
        setLiveLoading(false);
      }
    }

    fetchKgGraph(API_BASE, token, { includeLux: 'linked', signal: ctrl.signal })
      .then((resp) => {
        if ((resp.counts.luxNodes ?? 0) > 0 && liveAbortRef.current === ctrl) applyLiveResponse(resp);
      })
      .catch(() => {
        /* the curated graph is already showing; LUX links are optional */
      });
  }, [session, applyLiveResponse]);

  useEffect(() => () => liveAbortRef.current?.abort(), []);

  // Start loading on first render.
  const autoLoadedRef = useRef(false);
  useEffect(() => {
    if (autoLoadedRef.current || liveGraph) return;
    autoLoadedRef.current = true;
    void loadLive();
  }, [liveGraph, loadLive]);

  const retryLive = useCallback(() => {
    setLiveError(null);
    void loadLive();
  }, [loadLive]);

  return {
    graph: liveGraph,
    /** Waiting for the first graph. */
    loading: liveLoading && !liveGraph,
    error: liveError,
    liveLoading,
    liveError,
    dismissLiveError: () => setLiveError(null),
    retryLive,
    setLiveGraph,
    datasetMeta,
    /** Live records not drawn because their ontology class has no NodeType. */
    unmapped,
  };
}

export type HeritageCollection = ReturnType<typeof useHeritageCollection>;
