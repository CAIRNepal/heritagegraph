'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';

import {
  fetchHeritageDemoCorpus,
  type CorpusProvenance,
  type GraphData,
} from '@/app/(site)/heritage-museum/heritage-data';
import { getPublicApiUrl, isPublicApiUrlConfigured } from '@/lib/api-base';
import { attachRelations, kgToGraphData } from '@/lib/heritage-museum/live-graph';
import { fetchKgGraph, type KgGraphResponse } from '@/lib/kg-graph';
import { datasetMetaFromKgResponse, type DatasetMeta } from '@/lib/provenance';

export type CollectionSource = 'demo' | 'live';
export type LiveError = 'unconfigured' | 'notfound' | 'timeout' | 'live';

export const API_BASE = getPublicApiUrl();
/** Give up on the live graph after this long and say so, rather than spin forever. */
const LIVE_TIMEOUT_MS = 20_000;

/**
 * Which collection a visit opens on.
 *
 * The live reviewed graph, whenever the API is configured: a public museum
 * must not present a frozen snapshot as the collection. Operators can hold
 * the default at the sample until the live graph meets the readiness bar
 * (docs/adr/0001: >= ~300 records, warm load < 2 s) with
 * NEXT_PUBLIC_MUSEUM_DEFAULT_SOURCE=demo. A link with ?source= always wins.
 */
export function defaultCollectionSource(): CollectionSource {
  if (process.env.NEXT_PUBLIC_MUSEUM_DEFAULT_SOURCE === 'demo') return 'demo';
  return API_BASE && isPublicApiUrlConfigured() ? 'live' : 'demo';
}

/**
 * The heritage collection the museum and the atlas both show: the live
 * reviewed knowledge graph (default), or the labelled sample collection, a
 * dated snapshot of that graph.
 *
 * The live graph loads curated records first, then Yale LUX links in the
 * background, merged only if they add anything. Both come from the backend's
 * shared cache, so neither is rebuilt per visit. A failure is shown, with
 * retry and a way to the sample; it never falls back on its own.
 */
export function useHeritageCollection() {
  const { data: session } = useSession();

  const [source, setSource] = useState<CollectionSource>(defaultCollectionSource);
  const [unmapped, setUnmapped] = useState(0);

  const [demoGraph, setDemoGraph] = useState<GraphData | null>(null);
  const [demoProvenance, setDemoProvenance] = useState<CorpusProvenance | null>(null);
  const [demoLoading, setDemoLoading] = useState(true);
  const [demoError, setDemoError] = useState<string | null>(null);

  const [liveGraph, setLiveGraph] = useState<GraphData | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<LiveError | null>(null);
  const [datasetMeta, setDatasetMeta] = useState<DatasetMeta | null>(null);
  const liveAbortRef = useRef<AbortController | null>(null);
  /** A curated-graph request is running (guards against a second, duplicate one). */
  const liveInFlightRef = useRef(false);

  useEffect(() => {
    fetchHeritageDemoCorpus()
      .then(({ graph, provenance }) => {
        setDemoGraph(graph);
        setDemoProvenance(
          provenance
            ? { retrieved: provenance.retrieved, generatedBy: provenance.generatedBy, imageSource: provenance.imageSource, note: provenance.note }
            : null,
        );
        setDemoLoading(false);
      })
      .catch(() => {
        setDemoError('demo');
        setDemoLoading(false);
      });
  }, []);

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

  // Live is the default source: start loading it on first render.
  const autoLoadedRef = useRef(false);
  useEffect(() => {
    if (autoLoadedRef.current || source !== 'live' || liveGraph) return;
    autoLoadedRef.current = true;
    void loadLive();
  }, [source, liveGraph, loadLive]);

  /** Switch collections. Returns false when live data is not configured. */
  const switchTo = useCallback(
    (next: CollectionSource): boolean => {
      if (next === 'live') {
        if (!API_BASE || !isPublicApiUrlConfigured()) {
          setLiveError('unconfigured');
          return false;
        }
        setSource('live');
        if (!liveGraph && !liveInFlightRef.current) void loadLive();
      } else {
        setSource('demo');
        setLiveError(null);
      }
      return true;
    },
    [liveGraph, loadLive],
  );

  const retryLive = useCallback(() => {
    setLiveError(null);
    void loadLive();
  }, [loadLive]);

  const graph = source === 'live' ? liveGraph : demoGraph;
  return {
    source,
    switchTo,
    graph,
    /** Waiting for the first graph of the current source. */
    loading: source === 'live' ? liveLoading && !liveGraph : demoLoading,
    error: source === 'live' ? liveError : demoError,
    liveLoading,
    liveError,
    dismissLiveError: () => setLiveError(null),
    retryLive,
    setLiveGraph,
    datasetMeta: source === 'live' ? datasetMeta : null,
    /** Live records not drawn because their ontology class has no NodeType. */
    unmapped: source === 'live' ? unmapped : 0,
    demoProvenance,
    demoCount: demoGraph?.nodes.length ?? 0,
  };
}

export type HeritageCollection = ReturnType<typeof useHeritageCollection>;
