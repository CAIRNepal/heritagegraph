/**
 * Build the museum's record-level extension from the live public knowledge graph.
 *
 * Runs per request in `/api/heritage-demo` on whatever the backend's
 * publication-policy-enforced `kg/graph` endpoint returned; nothing about it is
 * bundled or frozen, so unpublishing a record removes it here too. It carries
 * only what the graph can source: labels (incl. Nepali), cited descriptions,
 * licensed photographs, own coordinates, dates, typed links and each record's
 * own source. A record naming a curated original is folded into it.
 */

import { rdfTypeToNodeType, type KgGraphNode, type KgGraphResponse } from '@/lib/kg-graph';

export interface CuratedItem {
  '@id': string;
  label?: string;
  nodeType: string;
}

/** Edges that describe a record rather than connect it. */
const SKIP_PREDICATES = new Set(['instance_of', 'cites']);

/**
 * Same subject, different name: the graph labels these only in Devanagari,
 * so name matching cannot see them. Keyed by the Wikidata item each cites.
 */
const SAME_AS_CURATED: Record<string, string> = {
  Q11378: 'heritage:ShivaLord', // शिव
};

/** Kinds that can name the same subject; a temple is never its goddess. */
const KIND_FAMILY: Record<string, string> = {
  Temple: 'site',
  ArchitecturalStructure: 'site',
  BuddhistMonument: 'site',
  SacredSite: 'site',
  Settlement: 'site',
  Place: 'site',
  Festival: 'event',
  HistoricalEvent: 'event',
  RitualEvent: 'event',
  TimeSpan: 'period',
  HistoricalPeriod: 'period',
};
const family = (nodeType: string) => KIND_FAMILY[nodeType] ?? nodeType;

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/[—–-].*$/, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\b(the|temple|stupa|mandir)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function ownCoords(n: KgGraphNode): { lat?: string; long?: string; coordinateSource?: string } {
  if (n.coordinateSource === 'inherited' || n.lat == null || n.long == null) return {};
  return { lat: String(n.lat), long: String(n.long), ...(n.coordinateSource ? { coordinateSource: n.coordinateSource } : {}) };
}


export function buildKgExtension(kg: KgGraphResponse, curatedGraph: CuratedItem[]) {
  const curatedByName = new Map<string, { id: string; family: string }>();
  const curatedIds = new Set<string>(curatedGraph.map((item) => item['@id']));
  for (const item of curatedGraph) if (item.label) curatedByName.set(norm(item.label), { id: item['@id'], family: family(item.nodeType) });

  const typed = new Map<string, { node: KgGraphNode; nodeType: string }>();
  for (const n of kg.nodes) {
    const nodeType = rdfTypeToNodeType(n.types);
    if (nodeType) typed.set(n.id, { node: n, nodeType });
  }

  // Same subject as a curated original: link to the original instead.
  const alias = new Map<string, string>();
  for (const [id, { node, nodeType }] of typed) {
    const qid = node.recordSource?.citation?.match(/\bWikidata (Q\d+)/)?.[1];
    const named = curatedByName.get(norm(node.label));
    const hit = (named && named.family === family(nodeType) ? named.id : undefined) ?? (qid ? SAME_AS_CURATED[qid] : undefined);
    if (hit) {
      alias.set(id, hit);
    }
  }
  const resolve = (id: string) => alias.get(id) ?? id;

  const edges = kg.edges.filter((e) => typed.has(e.source) && typed.has(e.target) && !SKIP_PREDICATES.has(e.predicateLocal));
  const photographed = [...typed.values()].filter(({ node }) => node.imageUrl && !alias.has(node.id)).map(({ node }) => node.id);
  const keep = new Set(photographed);
  for (const e of edges) {
    if (keep.has(e.source) && !alias.has(e.target)) keep.add(e.target);
    if (keep.has(e.target) && !alias.has(e.source)) keep.add(e.source);
  }

  const relationsOf = new Map<string, { predicate: string; target: string }[]>();
  for (const e of edges) {
    const s = resolve(e.source);
    const o = resolve(e.target);
    if (s === o || (!keep.has(e.source) && !keep.has(e.target))) continue;
    if (alias.has(e.source)) continue; // links from a curated original stay as the original authored them
    if (!keep.has(e.source)) continue;
    if (!keep.has(o) && !curatedIds.has(o)) continue; // target outside the extension
    const list = relationsOf.get(s) ?? relationsOf.set(s, []).get(s)!;
    if (!list.some((r) => r.predicate === e.predicateLocal && r.target === o)) list.push({ predicate: e.predicateLocal, target: o });
  }

  const graph = [...keep]
    .sort()
    .map((id) => {
      const { node, nodeType } = typed.get(id)!;
      const ne = node.labels?.ne ?? node.labels?.new;
      const sourced = Boolean(node.recordSource);
      const images = (node.images ?? []).filter((u) => node.imageCredits?.[u]);
      return {
        '@id': id,
        nodeType,
        label: node.label,
        ...(ne && ne !== node.label ? { labelNe: ne } : {}),
        description: sourced && node.comment ? node.comment : '',
        storyText: '',
        ...ownCoords(node),
        ...(node.inceptionYear ? { inceptionYear: String(node.inceptionYear) } : {}),
        ...(images.length ? { imageUrl: images[0], images, imageCredits: Object.fromEntries(images.map((u) => [u, node.imageCredits![u]])) } : {}),
        ...(node.recordSource ? { recordSource: node.recordSource } : {}),
        kgRelations: relationsOf.get(id) ?? [],
      };
    });

  return {
    _provenance: {
      source: `${kg.graph} (scope=reviewed, fetched live)`,
      records: graph.length,
      note:
        'Fetched per request from the publication-policy-enforced public knowledge graph. Only sourced fields: labels, cited descriptions, licensed photographs, own coordinates, dates, typed links and each record’s own source. Records matching a curated original by name are folded into it.',
    },
    '@graph': graph,
  };
}
