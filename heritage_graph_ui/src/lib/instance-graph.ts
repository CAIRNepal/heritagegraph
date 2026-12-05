import { apiFetch } from '@/lib/api-client';
import { fetchKgGraph, type KgEdgeProvenance, type KgGraphResponse } from '@/lib/kg-graph';

/**
 * HeritageGraph — live instance graph for the researcher Graph View.
 *
 * Reads the backend's reviewed knowledge-graph projection
 * (`/api/v1/cidoc/kg/graph/`), the same payload the museum renders: stored
 * relations only, with per-edge provenance, published records only, identity
 * clusters already collapsed, served from the backend's shared cache.
 *
 * It used to rebuild the graph in the browser from 13 REST lists, inferring
 * edges by name matching, regex "mentions" in descriptions and co-location.
 * Those were guesses presented as relations; they are gone (docs/adr/0001).
 * A failed load throws so the view can show an error, never an empty canvas.
 */

/* ══════════════════════════════════════════════════════
 *  Types
 * ══════════════════════════════════════════════════════ */

export type InstanceCategory =
  | 'structure'
  | 'deity'
  | 'person'
  | 'location'
  | 'event'
  | 'ritual'
  | 'festival'
  | 'guthi'
  | 'monument'
  | 'iconography'
  | 'period'
  | 'tradition'
  | 'source';

export interface InstanceNode {
  id: string; // resource IRI
  label: string;
  category: InstanceCategory;
  entityType: string;
  description: string;
  apiEndpoint: string;
  /** Display fields for the detail panel; `id` is the record's primary key. */
  rawData: Record<string, unknown>;
}

export interface InstanceEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  edgeType: 'relation' | 'location' | 'type_hierarchy' | 'fork';
  /** Who asserted it, from which source, how confidently (assertion-backed edges). */
  provenance?: KgEdgeProvenance | null;
}

export interface InstanceGraphData {
  nodes: InstanceNode[];
  edges: InstanceEdge[];
  /** Records in the projection whose type the view has no category for. */
  unmapped: number;
}

/* ══════════════════════════════════════════════════════
 *  Category colours — distinct from ontology schema colours
 * ══════════════════════════════════════════════════════ */

export const INSTANCE_CATEGORY_COLORS: Record<
  InstanceCategory,
  { bg: string; border: string; text: string; label: string; icon: string }
> = {
  structure:    { bg: '#3b82f6', border: '#2563eb', text: '#fff', label: 'Structures',   icon: '🏛️' },
  deity:        { bg: '#8b5cf6', border: '#7c3aed', text: '#fff', label: 'Deities',      icon: '🙏' },
  person:       { bg: '#10b981', border: '#059669', text: '#fff', label: 'People',        icon: '👤' },
  location:     { bg: '#06b6d4', border: '#0891b2', text: '#fff', label: 'Places',        icon: '📍' },
  event:        { bg: '#f59e0b', border: '#d97706', text: '#fff', label: 'Events',        icon: '📅' },
  ritual:       { bg: '#ef4444', border: '#dc2626', text: '#fff', label: 'Rituals',       icon: '🔥' },
  festival:     { bg: '#f97316', border: '#ea580c', text: '#fff', label: 'Festivals',     icon: '🎉' },
  guthi:        { bg: '#14b8a6', border: '#0d9488', text: '#fff', label: 'Guthis',        icon: '🏘️' },
  monument:     { bg: '#6366f1', border: '#4f46e5', text: '#fff', label: 'Monuments',     icon: '🗿' },
  iconography:  { bg: '#ec4899', border: '#db2777', text: '#fff', label: 'Iconography',   icon: '🎨' },
  period:       { bg: '#84cc16', border: '#65a30d', text: '#fff', label: 'Periods',       icon: '⏳' },
  tradition:    { bg: '#a855f7', border: '#9333ea', text: '#fff', label: 'Traditions',    icon: '📜' },
  source:       { bg: '#78716c', border: '#57534e', text: '#fff', label: 'Sources',       icon: '📚' },
};

/* ══════════════════════════════════════════════════════
 *  Projection → view model
 * ══════════════════════════════════════════════════════ */

const CATEGORIES = new Set<string>(Object.keys(INSTANCE_CATEGORY_COLORS));

/**
 * rdf:type local name → category, for records whose IRI segment is not itself
 * a category (contributed cultural entities live under `/entity/<uuid>`).
 */
const CATEGORY_BY_TYPE: Record<string, InstanceCategory> = {
  ArchitecturalStructure: 'structure',
  Temple: 'structure',
  BuddhistMonument: 'monument',
  Monument: 'monument',
  Deity: 'deity',
  Person: 'person',
  Place: 'location',
  Location: 'location',
  Settlement: 'location',
  SacredSite: 'location',
  Event: 'event',
  HistoricalEvent: 'event',
  RitualEvent: 'ritual',
  Ritual: 'ritual',
  Festival: 'festival',
  Guthi: 'guthi',
  IconographicObject: 'iconography',
  HistoricalPeriod: 'period',
  TimeSpan: 'period',
  Tradition: 'tradition',
  Source: 'source',
  Document: 'source',
};

/** Location predicates (the family the backend propagates coordinates along). */
const LOCATION_PREDICATE_RE = /(located|location|place|took_place|P53|P55|P7_|P89|situated)/i;

function localName(iri: string): string {
  const i = Math.max(iri.lastIndexOf('#'), iri.lastIndexOf('/'));
  return i >= 0 ? iri.slice(i + 1) : iri;
}

/** `{base}/<segment>/<id>` → [segment, id]. */
function iriParts(iri: string): [string, string] | null {
  const m = iri.match(/\/([a-z_]+)\/([^/#]+)$/);
  return m ? [m[1], m[2]] : null;
}

export function categoryFor(iri: string, types: string[]): InstanceCategory | null {
  const segment = iriParts(iri)?.[0];
  if (segment && CATEGORIES.has(segment)) return segment as InstanceCategory;
  for (const t of types) {
    const c = CATEGORY_BY_TYPE[localName(t)];
    if (c) return c;
  }
  return null;
}

/** Turn the kg/graph payload into the view model. Pure; exported for tests. */
export function kgToInstanceGraph(resp: KgGraphResponse): InstanceGraphData {
  const nodes: InstanceNode[] = [];
  const kept = new Set<string>();
  let unmapped = 0;

  for (const n of resp.nodes) {
    const category = categoryFor(n.id, n.types);
    if (!category) {
      unmapped += 1;
      continue;
    }
    kept.add(n.id);
    const pk = iriParts(n.id)?.[1] ?? n.id;
    const typeName = n.types.length ? localName(n.types[0]) : category;
    const coords =
      n.lat && n.long
        ? `${n.lat}, ${n.long}${n.coordinateSource === 'inherited' ? ' (from containing place)' : ''}`
        : undefined;
    nodes.push({
      id: n.id,
      label: n.label,
      category,
      entityType: typeName,
      description: n.comment ?? '',
      apiEndpoint: n.id,
      rawData: {
        id: pk,
        type: typeName,
        date: n.inceptionYear ?? undefined,
        coordinates: coords,
        source: n.recordSource?.name ?? n.recordSource?.citation ?? undefined,
        also_recorded_as: n.clusterAliases?.length ? n.clusterAliases.join('; ') : undefined,
        layer: n.sourceLayer === 'lux' ? 'Yale LUX (linked)' : undefined,
        iri: n.id,
      },
    });
  }

  const edges: InstanceEdge[] = [];
  resp.edges.forEach((e, i) => {
    if (!kept.has(e.source) || !kept.has(e.target)) return;
    const predicate = e.predicateLocal || localName(e.predicate);
    edges.push({
      id: `kg_${i}`,
      source: e.source,
      target: e.target,
      label: e.predicateLabel || predicate,
      edgeType: LOCATION_PREDICATE_RE.test(predicate) ? 'location' : 'relation',
      provenance: e.provenance ?? null,
    });
  });

  return { nodes, edges, unmapped };
}

/* ══════════════════════════════════════════════════════
 *  Fetch
 * ══════════════════════════════════════════════════════ */

/** The reviewed public graph. Throws on any failure (the view shows it). */
export async function fetchInstanceGraphData(
  apiBaseUrl: string,
  token?: string,
  options?: { signal?: AbortSignal },
): Promise<InstanceGraphData> {
  if (!apiBaseUrl) {
    throw new Error('NEXT_PUBLIC_API_URL is not configured, so the live graph cannot load.');
  }
  const resp = await fetchKgGraph(apiBaseUrl, token, {
    signal: options?.signal,
    scope: 'reviewed',
    includeLux: 'none',
  });
  return kgToInstanceGraph(resp);
}

/* ══════════════════════════════════════════════════════
 *  Fork overlay (contributed cultural entities)
 * ══════════════════════════════════════════════════════ */

interface CulturalEntityRow {
  entity_id: string;
  parent_entity?: string | null;
}

/**
 * Fork links (a contributed record derived from another) are not part of the
 * RDF projection. They are drawn as an overlay between records the graph
 * already shows, matched by entity id, and never add nodes, so no edge can
 * point at something that is not on the canvas.
 */
export async function fetchForkEdges(
  apiBaseUrl: string,
  graph: InstanceGraphData,
  token?: string,
  options?: { signal?: AbortSignal; maxPages?: number },
): Promise<InstanceEdge[]> {
  const nodeByEntityId = new Map<string, string>();
  for (const n of graph.nodes) {
    const parts = iriParts(n.id);
    if (parts && parts[0] === 'entity') nodeByEntityId.set(parts[1], n.id);
  }
  if (!nodeByEntityId.size) return [];

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const rows: CulturalEntityRow[] = [];
  let url: string | null = `${apiBaseUrl}/api/v1/data/cultural-entities/?limit=100&offset=0`;
  for (let page = 0; url && page < (options?.maxPages ?? 20); page++) {
    const res = await apiFetch(url, { headers, signal: options?.signal });
    if (!res.ok) throw new Error(`cultural-entities responded ${res.status}`);
    const body = await res.json();
    rows.push(...((body.results ?? body) as CulturalEntityRow[]));
    url = typeof body.next === 'string' ? body.next : null;
  }

  const edges: InstanceEdge[] = [];
  for (const row of rows) {
    if (!row.parent_entity) continue;
    const child = nodeByEntityId.get(String(row.entity_id));
    const parent = nodeByEntityId.get(String(row.parent_entity));
    if (!child || !parent || child === parent) continue;
    edges.push({ id: `fork_${row.entity_id}`, source: parent, target: child, label: 'fork', edgeType: 'fork' });
  }
  return edges;
}

export function withForkEdges(base: InstanceGraphData, forkEdges: InstanceEdge[]): InstanceGraphData {
  return forkEdges.length ? { ...base, edges: [...base.edges, ...forkEdges] } : base;
}

/* ══════════════════════════════════════════════════════
 *  Helper: get instance stats
 * ══════════════════════════════════════════════════════ */

export function getInstanceStats(data: InstanceGraphData) {
  const byCategory = new Map<InstanceCategory, number>();
  for (const node of data.nodes) {
    byCategory.set(node.category, (byCategory.get(node.category) || 0) + 1);
  }
  return {
    totalEntities: data.nodes.length,
    totalRelationships: data.edges.length,
    relationEdges: data.edges.filter((e) => e.edgeType === 'relation').length,
    locationEdges: data.edges.filter((e) => e.edgeType === 'location').length,
    categories: byCategory.size,
    byCategory: Object.fromEntries(byCategory),
  };
}
