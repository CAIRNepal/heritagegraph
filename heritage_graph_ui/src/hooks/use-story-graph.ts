'use client';

import { useEffect, useMemo, useState } from 'react';

import { getPublicApiUrl } from '@/lib/api-base';
import { fetchKgGraph, type KgGraphResponse } from '@/lib/kg-graph';
import { indexGraph, type GraphIndex } from '@/lib/stories/build-story';
import { loadDemoKgGraph } from '@/lib/stories/demo-graph';

export type StoryGraphSource = 'live' | 'demo';

// One request per page load, shared by every story surface: moving from a
// record to its story or to a neighbour must not refetch the whole graph.
// The fetch time travels with the graph: a story cites the graph as it was
// when this page read it, not "now".
//
// When the live graph can't be reached, the frozen sample stands in, and the
// page says so: a record link from the front page (which reads that sample)
// then lands on the record instead of an error.
interface Loaded {
  graph: KgGraphResponse;
  fetchedAt: string;
  source: StoryGraphSource;
}
let pending: Promise<Loaded> | null = null;

function loadGraph(): Promise<Loaded> {
  if (!pending) {
    pending = fetchKgGraph(getPublicApiUrl(), undefined, { includeLux: 'none' })
      .then((graph): Loaded => ({ graph, fetchedAt: new Date().toISOString(), source: 'live' }))
      .catch(async (err) => {
        try {
          const graph = await loadDemoKgGraph();
          return { graph, fetchedAt: new Date().toISOString(), source: 'demo' } as Loaded;
        } catch {
          pending = null;
          throw err;
        }
      });
  }
  return pending;
}

export interface StoryGraphState {
  index: GraphIndex | null;
  /** When the graph was read from the server (ISO timestamp). */
  fetchedAt: string | null;
  /** `demo` when the live graph was unreachable and the frozen sample is shown. */
  source: StoryGraphSource | null;
  loading: boolean;
  error: string | null;
}

/** The reviewed public graph, indexed for story building. */
export function useStoryGraph(): StoryGraphState {
  const [graph, setGraph] = useState<KgGraphResponse | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [source, setSource] = useState<StoryGraphSource | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadGraph()
      .then((g) => {
        if (!alive) return;
        setGraph(g.graph);
        setFetchedAt(g.fetchedAt);
        setSource(g.source);
      })
      .catch((err: unknown) => alive && setError(err instanceof Error ? err.message : String(err)));
    return () => {
      alive = false;
    };
  }, []);

  const index = useMemo(() => (graph ? indexGraph(graph) : null), [graph]);
  return { index, fetchedAt, source, loading: !graph && !error, error };
}
