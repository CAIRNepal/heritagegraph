/**
 * One real record, resolved for the front page.
 *
 * The entry page used to explain the graph in prose and illustrate it with an
 * unlabelled web of dots. A first-time visitor understands a graph faster by
 * seeing one record and what it is connected to — so the page shows one, read
 * straight from the frozen corpus the museum also serves.
 *
 * Nothing here is written for the page. The name, links, photograph credit and
 * citation are the record's own; if the record or its photograph is missing,
 * this returns null and the page shows no card rather than an invented one.
 */

import kg from '@/data/heritage-demo-kg.json';
import type { ImageCredit } from '@/app/(site)/heritage-museum/heritage-data';
import { provenanceTier, type ProvenanceTier } from '@/lib/heritage-museum/provenance-tier';

/** Akash Bhairav temple, Indra Chowk: the corpus record with the most kinds of link. */
import { FEATURED_RECORD_ID } from './featured-id';
export { FEATURED_RECORD_ID };

/** Predicates the card knows how to say in plain words (keys under `unescoEntry.featured.rel`). */
const RELATION_KEYS: Record<string, string> = {
  P55_has_current_location: 'location',
  located_in: 'location',
  dedicated_to: 'dedicatedTo',
  hasReligiousTradition: 'tradition',
};

export interface FeaturedLink {
  relation: string;
  label: string;
  labelNe: string | null;
  nodeType: string;
  id: string;
}

export interface FeaturedRecord {
  id: string;
  label: string;
  labelNe: string | null;
  description: string;
  image: { url: string; credit: ImageCredit | null } | null;
  links: FeaturedLink[];
  citation: string;
  sourceName: string;
  /** Who stands behind the content: reviewed, imported and unreviewed, … */
  tier: ProvenanceTier | null;
}

interface Node {
  '@id': string;
  nodeType: string;
  label: string;
  labelNe?: string | null;
  description?: string;
  imageUrl?: string;
  imageCredits?: Record<string, ImageCredit>;
  recordSource?: { name?: string; citation?: string; contributor?: string; status?: string };
  kgRelations?: { predicate: string; target: string }[];
}

function tierOf(rs: Node['recordSource']): ProvenanceTier | null {
  if (!rs) return null;
  return provenanceTier({
    name: rs.name ?? null,
    url: null,
    citation: rs.citation ?? null,
    contributor: rs.contributor ?? null,
    status: rs.status ?? null,
  });
}

/**
 * Wikimedia's `thumb.` host serves the same files as the thumbnail path on
 * `upload.`, which is the host next/image is configured to allow.
 */
function servableImage(url: string): string {
  const m = url.match(/^https:\/\/thumb\.wikimedia\.org\/(wikipedia\/commons\/thumb\/.+?)\/\d+px-(.+)$/);
  return m ? `https://upload.wikimedia.org/${m[1]}/960px-${m[2]}` : url;
}

export function featuredRecord(id: string = FEATURED_RECORD_ID): FeaturedRecord | null {
  const graph = (kg as unknown as { '@graph': Node[] })['@graph'];
  const byId = new Map(graph.map((n) => [n['@id'], n]));
  const node = byId.get(id);
  const citation = node?.recordSource?.citation;
  if (!node || !citation) return null;

  const links: FeaturedLink[] = [];
  for (const rel of node.kgRelations ?? []) {
    const relation = RELATION_KEYS[rel.predicate];
    const target = byId.get(rel.target);
    if (!relation || !target) continue;
    links.push({
      relation,
      label: target.label,
      labelNe: target.labelNe ?? null,
      nodeType: target.nodeType,
      id: target['@id'],
    });
  }

  const rawImage = node.imageUrl;
  return {
    id: node['@id'],
    label: node.label,
    labelNe: node.labelNe ?? null,
    description: node.description ?? '',
    image: rawImage
      ? { url: servableImage(rawImage), credit: node.imageCredits?.[rawImage] ?? null }
      : null,
    links,
    citation,
    sourceName: node.recordSource?.name ?? '',
    tier: tierOf(node.recordSource),
  };
}

export interface CorpusHit {
  id: string;
  label: string;
  labelNe: string | null;
  nodeType: string;
  description: string;
  imageUrl: string | null;
  tier: ProvenanceTier | null;
}

/**
 * What the museum's search would list for `term`: records whose name or
 * description contains it, in corpus order. Used on the front page to show a
 * real search result rather than a drawn one.
 */
export function searchCorpus(term: string, limit = 5): CorpusHit[] {
  const needle = term.trim().toLowerCase();
  if (!needle) return [];
  const graph = (kg as unknown as { '@graph': Node[] })['@graph'];
  return graph
    .filter((n) => `${n.label} ${n.labelNe ?? ''} ${n.description ?? ''}`.toLowerCase().includes(needle))
    .slice(0, limit)
    .map((n) => ({
      id: n['@id'],
      label: n.label,
      labelNe: n.labelNe ?? null,
      nodeType: n.nodeType,
      description: n.description ?? '',
      imageUrl: n.imageUrl ? servableImage(n.imageUrl) : null,
      tier: tierOf(n.recordSource),
    }));
}

/** A frozen record's name by its URL segment and key, for page titles. */
export function frozenRecordLabel(segment: string, pk: string): string | null {
  const graph = (kg as unknown as { '@graph': Node[] })['@graph'];
  const suffix = `/resource/${segment}/${pk}`;
  return graph.find((n) => n['@id'].endsWith(suffix))?.label ?? null;
}

/**
 * One photographed record of each kind, for the front page's "What's in it".
 * Real corpus records in corpus order; a kind with no photographed record is
 * left out rather than filled with an unillustrated one.
 */
export function sampleRecords(nodeTypes: string[], exclude: string[] = []): CorpusHit[] {
  const graph = (kg as unknown as { '@graph': Node[] })['@graph'];
  const out: CorpusHit[] = [];
  for (const type of nodeTypes) {
    const n = graph.find((r) => r.nodeType === type && r.imageUrl && !exclude.includes(r['@id']));
    if (!n) continue;
    out.push({
      id: n['@id'],
      label: n.label,
      labelNe: n.labelNe ?? null,
      nodeType: n.nodeType,
      description: n.description ?? '',
      imageUrl: n.imageUrl ? servableImage(n.imageUrl) : null,
      tier: tierOf(n.recordSource),
    });
  }
  return out;
}
