import type { GraphData, GraphLink, GraphNode, ImageCredit } from '@/app/(site)/heritage-museum/heritage-data';
import { NODE_TYPE_CONFIG } from '@/app/(site)/heritage-museum/heritage-data';
import type { KgGraphNode } from '@/lib/kg-graph';
import type { NodeType } from '@/lib/ontology/__generated__/heritage-viz-config';

function linkEndpointId(endpoint: string | GraphNode): string {
  return typeof endpoint === 'string' ? endpoint : endpoint.id;
}

/** Narrative + key facts for live KG nodes; prefers API comment/media over placeholders. */
export function enrichKgNodeForMuseum(
  n: KgGraphNode,
  nodeType: NodeType,
): Pick<
  GraphNode,
  'description' | 'storyText' | 'keyFacts' | 'imageUrl' | 'images' | 'imageCredits'
> {
  const cfg = NODE_TYPE_CONFIG[nodeType];
  const isLux = n.sourceLayer === 'lux';
  const typeLabel = cfg.label;

  /*
   * The API's `rdfs:comment`, or nothing.
   *
   * This used to fall back to a generated sentence — "X is a Temple entity in
   * the reviewed HeritageGraph public knowledge graph. Select related nodes…" —
   * which then became both `description` AND `storyText`, so a record with no
   * narrative rendered a paragraph about the data model as its own content.
   * There is no fallback now: the structured facts below are what an
   * un-narrated node has to show, and they are worth more than prose about the
   * schema.
   */
  const apiComment = n.comment?.trim() ?? '';
  // Empty, not a placeholder. `GraphNode.description` / `.storyText` are
  // non-optional strings and every consumer already guards on truthiness, so ''
  // is the "nothing recorded" value the UI knows how to render honestly.
  const description = apiComment;

  const keyFacts: Array<{ label: string; value: string }> = [];
  if (isLux && n.externalUri) {
    keyFacts.push({ label: 'Yale LUX', value: n.externalUri });
  }
  if (n.narrativeSource) {
    keyFacts.push({ label: 'Narrative source', value: n.narrativeSource });
  }
  if (n.imageSource) {
    keyFacts.push({ label: 'Image source', value: n.imageSource });
  }
  keyFacts.push({ label: 'Entity type', value: typeLabel });
  if (cfg.cidocMapping) {
    keyFacts.push({ label: 'CIDOC-CRM', value: cfg.cidocMapping });
  }
  if (n.inceptionYear?.trim()) {
    keyFacts.push({ label: 'Temporal', value: n.inceptionYear.trim() });
  }
  if (n.lat?.trim() && n.long?.trim()) {
    keyFacts.push({ label: 'Coordinates', value: `${n.lat.trim()}, ${n.long.trim()}` });
  }

  const imageCredits: Record<string, ImageCredit> | undefined = n.imageCredits
    ? Object.fromEntries(
        Object.entries(n.imageCredits).map(([url, c]) => [
          url,
          {
            license: c.license,
            licenseUrl: c.licenseUrl,
            artist: c.artist,
            descriptionUrl: c.descriptionUrl,
            source: c.source,
            retrieved: c.retrieved,
          },
        ]),
      )
    : undefined;

  return {
    description,
    storyText: description,
    keyFacts,
    imageUrl: n.imageUrl ?? undefined,
    images: n.images?.length ? n.images : n.imageUrl ? [n.imageUrl] : undefined,
    imageCredits,
  };
}

/**
 * Largest node count a force layout stays legible at in the museum canvas.
 * Past this the graph is a hairball: labels collide and targets overlap.
 */
export const GRAPH_RENDER_BUDGET = 60;

export interface CappedGraph {
  graph: GraphData;
  omitted: number;
  total: number;
}

/**
 * Trim a filtered graph to what can be read, keeping the most connected nodes.
 * `pinnedIds` (selection + neighbours) always survive.
 */
export function capGraphForRender(
  graph: GraphData,
  budget: number = GRAPH_RENDER_BUDGET,
  pinnedIds: ReadonlySet<string> = new Set(),
): CappedGraph {
  const total = graph.nodes.length;
  if (total <= budget) return { graph, omitted: 0, total };

  const degree = new Map<string, number>();
  for (const l of graph.links) {
    const src = linkEndpointId(l.source);
    const tgt = linkEndpointId(l.target);
    degree.set(src, (degree.get(src) ?? 0) + 1);
    degree.set(tgt, (degree.get(tgt) ?? 0) + 1);
  }

  const ranked = [...graph.nodes].sort((a, b) => {
    const aPin = pinnedIds.has(a.id) ? 1 : 0;
    const bPin = pinnedIds.has(b.id) ? 1 : 0;
    if (bPin !== aPin) return bPin - aPin;
    const aDeg = degree.get(a.id) ?? 0;
    const bDeg = degree.get(b.id) ?? 0;
    if (bDeg !== aDeg) return bDeg - aDeg;
    const aMedia = a.imageUrl || a.images?.length ? 1 : 0;
    const bMedia = b.imageUrl || b.images?.length ? 1 : 0;
    if (bMedia !== aMedia) return bMedia - aMedia;
    return a.label.localeCompare(b.label);
  });

  const nodes = ranked.slice(0, budget);
  const keptIds = new Set(nodes.map((n) => n.id));
  const links = graph.links.filter(
    (l) => keptIds.has(linkEndpointId(l.source)) && keptIds.has(linkEndpointId(l.target)),
  );

  return { graph: { nodes, links }, omitted: total - nodes.length, total };
}
