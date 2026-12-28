/**
 * What the record page draws as a graph: the record's own relations by label,
 * and one hop further through a shared record. Both come from the page's own
 * payloads (the catalog contract, ADR 0001), so the graph can show nothing the
 * publication gate has not already let through to the page.
 */

import type { RecordRelation, RelationGroup } from "@/lib/heritage-record";
import type { RelatedRecord } from "@/lib/record-source";

const MAX_GROUPS = 5;
const MAX_NODES = 5;
const MAX_BEYOND = 3;

export interface GraphNode {
  name: string;
  slug?: string;
  category?: RecordRelation["target"]["category"];
  /** Records reached through this one, which also share it with the record. */
  beyond: { name: string; slug: string }[];
}

export interface GraphGroup {
  label: string;
  /** What stands at this place: worded "Here", as the list words it. */
  here: boolean;
  nodes: GraphNode[];
  /** Links of this label that are not drawn. */
  more: number;
}

export interface Neighbourhood {
  groups: GraphGroup[];
  /** Links in the labels that are not drawn at all. */
  hidden: number;
}

/** `relations` must already be in the order the page lists them. */
export function neighbourhood(
  relations: RecordRelation[],
  totals: RelationGroup[] | undefined,
  related: RelatedRecord[],
): Neighbourhood {
  const byLabel = new Map<string, Map<string, RecordRelation>>();
  for (const r of relations) {
    const held = byLabel.get(r.label) ?? new Map<string, RecordRelation>();
    held.set(r.target.slug ?? r.target.name, r);
    byLabel.set(r.label, held);
  }
  const count = (label: string, held: number) =>
    Math.max(held, (totals ?? []).filter((g) => g.label === label).reduce((sum, g) => sum + g.total, 0));

  const labels = [...byLabel];
  const groups = labels.slice(0, MAX_GROUPS).map(([label, held]) => {
    const nodes = [...held.values()].slice(0, MAX_NODES).map(({ target }) => ({
      name: target.name,
      slug: target.slug,
      category: target.category,
      beyond: related
        // A shared place is not a hop: everything in a town would hang from it.
        .filter((r) => target.slug && r.because.some((s) => s.slug === target.slug && s.kind !== "location"))
        .slice(0, MAX_BEYOND)
        .map(({ name, slug }) => ({ name, slug })),
    }));
    const here = [...held.values()].every((r) => r.predicate === "has_current_location" && r.direction === "in");
    return { label, here, nodes, more: count(label, held.size) - nodes.length };
  });
  const hidden = labels.slice(MAX_GROUPS).reduce((sum, [label, held]) => sum + count(label, held.size), 0);
  return { groups, hidden };
}
