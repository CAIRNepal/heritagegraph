/**
 * Freeze records from the live knowledge graph into the museum's demo corpus.
 *
 * The demo corpus is the museum's default view: self-contained and always
 * rendering, but only 46 hand-made records. This adds records from the
 * reviewed public graph, frozen so the demo stays reproducible, and carrying
 * only what the graph can source:
 *
 *  - label, and the Nepali / Nepal Bhasa label where there is one;
 *  - the description only when the record cites a source;
 *  - photographs with the licence and author their Commons page states;
 *  - coordinates only when they are the record's own (never borrowed);
 *  - the date, the typed links, and the record's own source.
 *
 * Every photographed record is taken, with the records it links to so its
 * links resolve. A record whose name matches one of the 46 originals is the
 * same subject: it is dropped and its links point at the original.
 *
 * Usage (from heritage_graph_ui, with the backend running and
 * NEXT_PUBLIC_API_URL pointing at it):
 *   npm run freeze:kg        # write
 *   npm run check:kg         # fail if the frozen file is stale
 */

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { getPublicApiUrl } from '../src/lib/api-base';
import { rdfTypeToNodeType, type KgGraphNode, type KgGraphResponse } from '../src/lib/kg-graph';

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'src/data/heritage-demo-kg.json');
const API = getPublicApiUrl();
const CHECK = process.argv.includes('--check');

/** Edges that describe a record rather than connect it. */
const SKIP_PREDICATES = new Set(['instance_of', 'cites']);

function ownCoords(n: KgGraphNode): { lat?: string; long?: string; coordinateSource?: string } {
  if (n.coordinateSource === 'inherited' || n.lat == null || n.long == null) return {};
  return { lat: String(n.lat), long: String(n.long), ...(n.coordinateSource ? { coordinateSource: n.coordinateSource } : {}) };
}

async function main() {
  if (!API) throw new Error('Set NEXT_PUBLIC_API_URL to the backend origin');
  const res = await fetch(`${API}/api/v1/cidoc/kg/graph/?scope=reviewed&include_lux=none`);
  if (!res.ok) throw new Error(`kg/graph responded ${res.status}`);
  const kg = (await res.json()) as KgGraphResponse;

  const typed = new Map<string, { node: KgGraphNode; nodeType: string }>();
  for (const n of kg.nodes) {
    const nodeType = rdfTypeToNodeType(n.types);
    if (nodeType) typed.set(n.id, { node: n, nodeType });
  }

  // A standalone snapshot: photographed records plus their direct neighbours,
  // linked only among themselves. (It used to fold records into the
  // hand-written corpus, which is no longer served: docs/adr/0001.)
  const edges = kg.edges.filter((e) => typed.has(e.source) && typed.has(e.target) && !SKIP_PREDICATES.has(e.predicateLocal));
  const photographed = [...typed.values()].filter(({ node }) => node.imageUrl).map(({ node }) => node.id);
  const keep = new Set(photographed);
  for (const e of edges) {
    if (keep.has(e.source)) keep.add(e.target);
    if (keep.has(e.target)) keep.add(e.source);
  }

  const relationsOf = new Map<string, { predicate: string; target: string }[]>();
  for (const e of edges) {
    if (e.source === e.target || !keep.has(e.source) || !keep.has(e.target)) continue;
    const list = relationsOf.get(e.source) ?? relationsOf.set(e.source, []).get(e.source)!;
    if (!list.some((r) => r.predicate === e.predicateLocal && r.target === e.target)) list.push({ predicate: e.predicateLocal, target: e.target });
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

  const out = {
    _provenance: {
      generatedBy: 'scripts/freeze-kg-extension.ts',
      source: `${kg.graph} (scope=reviewed)`,
      records: graph.length,
      note:
        'Frozen from the reviewed public knowledge graph. Only sourced fields: labels, cited descriptions, licensed photographs, own coordinates, dates, typed links and each record’s own source. Served as the labelled "Sample collection" (?source=demo); the live graph is the default.',
    },
    '@graph': graph,
  };
  const serialized = JSON.stringify(out, null, 1) + '\n';

  if (CHECK) {
    const current = readFileSync(OUT, 'utf8');
    if (current !== serialized) {
      console.error('✗ heritage-demo-kg.json is stale — run: npm run freeze:kg');
      process.exit(1);
    }
    console.log('✓ knowledge-graph extension is up to date');
    return;
  }
  writeFileSync(OUT, serialized);
  console.log(`✓ ${graph.length} records (${photographed.length} photographed), ${edges.length} links considered`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
