import { afterEach, describe, expect, it, vi } from 'vitest';

import { categoryFor, fetchForkEdges, kgToInstanceGraph, withForkEdges } from '@/lib/instance-graph';
import type { KgGraphResponse } from '@/lib/kg-graph';

const B = 'https://api.example.org';
const HG = 'https://cair-nepal.org/heritagegraph/';

function resp(partial: Partial<KgGraphResponse>): KgGraphResponse {
  return { graph: 'g', nodes: [], edges: [], counts: { nodes: 0, edges: 0 }, ...partial };
}

describe('categoryFor', () => {
  it('uses the IRI segment when it is a category', () => {
    expect(categoryFor(`${B}/structure/12`, [])).toBe('structure');
    expect(categoryFor(`${B}/iconography/3`, [])).toBe('iconography');
  });

  it('falls back to the rdf:type for contributed entities', () => {
    expect(categoryFor(`${B}/entity/5f1c`, [`${HG}Festival`])).toBe('festival');
  });

  it('returns null for types the view cannot draw', () => {
    expect(categoryFor(`${B}/kumari_tenure/1`, [`${HG}KumariTenure`])).toBeNull();
  });
});

describe('kgToInstanceGraph', () => {
  const data = kgToInstanceGraph(
    resp({
      nodes: [
        { id: `${B}/structure/1`, types: [`${HG}ArchitecturalStructure`], label: 'Nyatapola', comment: 'Five-storey temple', lat: '27.67', long: '85.43', clusterAliases: ['Nyatapol'] },
        { id: `${B}/location/2`, types: [`${HG}Place`], label: 'Bhaktapur', comment: null, lat: null, long: null },
        { id: `${B}/kumari_tenure/3`, types: [`${HG}KumariTenure`], label: 'Tenure', comment: null, lat: null, long: null },
      ],
      edges: [
        { source: `${B}/structure/1`, target: `${B}/location/2`, predicate: 'p', predicateLocal: 'located_at', predicateLabel: 'located at', provenance: null },
        { source: `${B}/structure/1`, target: `${B}/kumari_tenure/3`, predicate: 'p', predicateLocal: 'related_to', predicateLabel: 'related to' },
      ],
    }),
  );

  it('keeps drawable records and counts the rest', () => {
    expect(data.nodes.map((n) => n.label)).toEqual(['Nyatapola', 'Bhaktapur']);
    expect(data.unmapped).toBe(1);
  });

  it('only keeps stored edges between drawn records, typed by predicate', () => {
    expect(data.edges).toHaveLength(1);
    expect(data.edges[0]).toMatchObject({ label: 'located at', edgeType: 'location' });
  });

  it('carries record fields for the detail panel', () => {
    expect(data.nodes[0].rawData).toMatchObject({ id: '1', also_recorded_as: 'Nyatapol', iri: `${B}/structure/1` });
    expect(data.nodes[0].description).toBe('Five-storey temple');
  });
});

describe('fetchForkEdges', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('links only entities already on the canvas and adds no nodes', async () => {
    const graph = kgToInstanceGraph(
      resp({
        nodes: [
          { id: `${B}/entity/a`, types: [`${HG}Festival`], label: 'A', comment: null, lat: null, long: null },
          { id: `${B}/entity/b`, types: [`${HG}Festival`], label: 'B', comment: null, lat: null, long: null },
        ],
      }),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            results: [
              { entity_id: 'b', parent_entity: 'a' },
              { entity_id: 'c', parent_entity: 'a' }, // c is not drawn: skipped
            ],
            next: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    const edges = await fetchForkEdges(B, graph);
    expect(edges).toEqual([
      { id: 'fork_b', source: `${B}/entity/a`, target: `${B}/entity/b`, label: 'fork', edgeType: 'fork' },
    ]);
    expect(withForkEdges(graph, edges).nodes).toHaveLength(2);
  });
});
