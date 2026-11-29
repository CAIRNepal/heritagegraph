/**
 * The frozen corpus as a knowledge-graph response, for when the live graph
 * cannot be reached.
 *
 * `scripts/freeze-kg-extension.ts` froze these records from the live graph;
 * this reverses that conversion so record and story pages can still show a
 * record (with a banner saying it is the sample) instead of dead-ending. It
 * adds nothing: labels, links, sources and credits are the frozen ones.
 */

import { RDF_CLASS_URI_TO_NODE_TYPE, RELATION_LABELS } from '@/lib/ontology/__generated__/heritage-viz-config';
import type { KgGraphEdge, KgGraphNode, KgGraphResponse, KgImageCredit, KgRecordSource } from '@/lib/kg-graph';

const CRM = 'http://www.cidoc-crm.org/cidoc-crm/';
const HG = 'https://cair-nepal.org/heritagegraph/';

interface FrozenRecord {
  '@id': string;
  nodeType: string;
  label: string;
  labelNe?: string;
  description?: string;
  lat?: string;
  long?: string;
  coordinateSource?: 'record' | 'gazetteer' | 'inherited';
  inceptionYear?: string;
  imageUrl?: string;
  images?: string[];
  imageCredits?: Record<string, KgImageCredit>;
  recordSource?: Partial<KgRecordSource>;
  kgRelations?: { predicate: string; target: string }[];
}

/** NodeType → the first rdf:type IRI that maps to it. */
const TYPE_IRI: Record<string, string> = {};
for (const [iri, nodeType] of Object.entries(RDF_CLASS_URI_TO_NODE_TYPE)) {
  TYPE_IRI[nodeType] ??= iri;
}

function predicateIri(local: string): string {
  return /^P\d+i?_/.test(local) ? `${CRM}${local}` : `${HG}${local}`;
}

function predicateLabel(local: string): string {
  const bare = local.replace(/^P\d+i?_/, '');
  return RELATION_LABELS[bare] ?? RELATION_LABELS[local] ?? bare.replace(/_/g, ' ');
}

export function frozenToKgGraph(records: FrozenRecord[]): KgGraphResponse {
  const ids = new Set(records.map((r) => r['@id']));
  const nodes: KgGraphNode[] = records.map((r) => ({
    id: r['@id'],
    types: TYPE_IRI[r.nodeType] ? [TYPE_IRI[r.nodeType]] : [],
    label: r.label,
    labels: (r.labelNe ? { en: r.label, ne: r.labelNe } : { en: r.label }) as Record<string, string>,
    recordSource: r.recordSource
      ? {
          name: r.recordSource.name ?? null,
          url: r.recordSource.url ?? null,
          citation: r.recordSource.citation ?? null,
          contributor: r.recordSource.contributor ?? null,
          status: r.recordSource.status ?? null,
        }
      : null,
    coordinateSource: r.coordinateSource,
    comment: r.description || null,
    lat: r.lat ?? null,
    long: r.long ?? null,
    inceptionYear: r.inceptionYear ?? null,
    imageUrl: r.imageUrl ?? null,
    images: r.images,
    imageCredits: r.imageCredits,
    sourceLayer: 'curated',
  }));
  const edges: KgGraphEdge[] = [];
  for (const r of records) {
    for (const rel of r.kgRelations ?? []) {
      if (!ids.has(rel.target)) continue;
      edges.push({
        source: r['@id'],
        target: rel.target,
        predicate: predicateIri(rel.predicate),
        predicateLocal: rel.predicate,
        predicateLabel: predicateLabel(rel.predicate),
        provenance: null,
      });
    }
  }
  return {
    graph: 'frozen-sample',
    nodes,
    edges,
    counts: { nodes: nodes.length, edges: edges.length },
  };
}

/** Loaded only when needed: the corpus is ~450 KB. */
export async function loadDemoKgGraph(): Promise<KgGraphResponse> {
  const mod = await import('@/data/heritage-demo-kg.json');
  const data = (mod.default ?? mod) as unknown as { '@graph': FrozenRecord[] };
  return frozenToKgGraph(data['@graph']);
}
