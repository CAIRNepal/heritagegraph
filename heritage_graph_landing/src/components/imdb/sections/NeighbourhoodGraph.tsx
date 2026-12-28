"use client";

import Link from "next/link";

import { HgIcon } from "@/components/hg-icon";
import { CATEGORY_ICON } from "@/lib/category-icons";
import type { RecordRelation, RelationGroup } from "@/lib/heritage-record";
import { neighbourhood, type Neighbourhood } from "@/lib/neighbourhood";
import type { RelatedRecord } from "@/lib/record-source";
import { useT } from "@/lib/use-t";

/** Two drawings of one tree: columns where there is room, an indented tree on a phone. */
interface Layout {
  width: number;
  row: number;
  /** x of the record, the labels, the linked records and the hop beyond. */
  root: number;
  group: number;
  node: number;
  beyond: number;
  /** Characters a name may take in each column. */
  chars: { root: number; node: number; beyond: number };
  stacked: boolean;
}

const WIDE: Layout = {
  width: 780, row: 30, root: 204, group: 240, node: 398, beyond: 592,
  chars: { root: 23, node: 25, beyond: 24 }, stacked: false,
};
const NARROW: Layout = {
  width: 340, row: 30, root: 16, group: 34, node: 56, beyond: 84,
  chars: { root: 36, node: 36, beyond: 32 }, stacked: true,
};

function short(text: string, chars: number): string {
  return text.length > chars ? `${text.slice(0, chars - 1).trimEnd()}…` : text;
}

/** A branch from one point to another, leaving and arriving level. */
function branch(x1: number, y1: number, x2: number, y2: number, stacked: boolean): string {
  if (stacked) return `M${x1} ${y1}V${y2 - 8}Q${x1} ${y2} ${x1 + 8} ${y2}H${x2}`;
  const mid = (x1 + x2) / 2;
  return `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`;
}

interface Placed {
  key: string;
  x: number;
  y: number;
  text: string;
  full: string;
  slug?: string;
  icon?: RecordRelation["target"]["category"];
  muted?: boolean;
}

function place(graph: Neighbourhood, layout: Layout, more: (count: number) => string) {
  const { row, group: gx, node: nx, beyond: bx, stacked, chars } = layout;
  const edges: string[] = [];
  const nodes: Placed[] = [];
  const labels: { x: number; y: number; text: string }[] = [];
  const groupAt: number[] = [];
  let line = stacked ? 1 : 0;
  const at = (n: number) => n * row + row / 2;

  graph.groups.forEach((g, gi) => {
    const first = line;
    // Stacked, the label has a line of its own above its records.
    if (stacked) line += 1;
    const rows: number[] = [];
    g.nodes.forEach((n, ni) => {
      const y = at(line);
      rows.push(y);
      nodes.push({ key: `${gi}-${ni}`, x: nx, y, text: short(n.name, chars.node), full: n.name, slug: n.slug, icon: n.category });
      line += 1;
      n.beyond.forEach((b, bi) => {
        const by = stacked || bi > 0 ? at(line++) : y;
        nodes.push({ key: `${gi}-${ni}-${bi}`, x: bx, y: by, text: short(b.name, chars.beyond), full: b.name, slug: b.slug, muted: true });
        const from = stacked ? nx : nx + 14 + Math.min(n.name.length, chars.node) * 7;
        edges.push(branch(Math.min(from, bx - 20), y + (stacked ? 8 : 0), bx - 8, by, stacked));
      });
    });
    if (g.more > 0) {
      const y = at(line++);
      rows.push(y);
      nodes.push({ key: `${gi}-more`, x: nx, y, text: more(g.more), full: "", muted: true });
    }
    const y = stacked ? at(first) : (rows[0] + rows[rows.length - 1]) / 2;
    groupAt.push(y);
    labels.push({ x: gx + (stacked ? 8 : 0), y: stacked ? y : y - 8, text: g.label });
    for (const ry of rows) edges.push(branch(stacked ? gx : gx + 96, stacked ? y + 8 : y, nx - 10, ry, stacked));
    if (!stacked) edges.push(`M${gx} ${y}H${gx + 96}`);
  });
  if (graph.hidden > 0) nodes.push({ key: "hidden", x: stacked ? gx : nx, y: at(line++), text: more(graph.hidden), full: "", muted: true });

  const height = line * row;
  const rootY = stacked ? row / 2 : height / 2;
  for (const y of groupAt) edges.push(branch(layout.root, rootY, gx - 2, y, stacked));
  return { edges, nodes, labels, height, rootY };
}

interface DrawingProps {
  layout: Layout;
  graph: Neighbourhood;
  name: string;
  more: (count: number) => string;
  className: string;
}

function Drawing({ layout, graph, name, more, className }: DrawingProps) {
  const { edges, nodes, labels, height, rootY } = place(graph, layout, more);
  return (
    <svg
      data-graph
      aria-hidden="true"
      viewBox={`0 0 ${layout.width} ${height}`}
      className={`w-full font-sans ${className}`}
      style={{ maxWidth: layout.width }}
    >
      {edges.map((d, i) => (
        <path key={i} d={d} className="fill-none stroke-outline" strokeWidth={1} />
      ))}
      <rect x={layout.root - 6} y={rootY - 6} width={12} height={12} className="fill-primary-fill" />
      <text
        x={layout.stacked ? layout.root + 14 : layout.root - 14}
        y={rootY}
        dominantBaseline="middle"
        textAnchor={layout.stacked ? "start" : "end"}
        className="fill-foreground font-serif text-[17px] font-semibold"
      >
        {short(name, layout.chars.root)}
      </text>
      {labels.map((l) => (
        <text key={l.text} x={l.x} y={l.y} dominantBaseline="middle" className="fill-muted-foreground text-[11px] tracking-wide uppercase">
          {l.text}
        </text>
      ))}
      {nodes.map((n) => {
        const body = (
          <>
            {n.full && <title>{n.full}</title>}
            {n.icon ? (
              <HgIcon name={CATEGORY_ICON[n.icon]} x={n.x - 8} y={n.y - 8} size={16} className="text-brand-gold" />
            ) : n.full ? (
              <circle cx={n.x} cy={n.y} r={3.5} className="fill-background stroke-ink" strokeWidth={1.5} />
            ) : null}
            <text
              x={n.x + 12}
              y={n.y}
              dominantBaseline="middle"
              className={`text-[13px] ${n.muted ? "fill-muted-foreground" : "fill-foreground"}`}
            >
              {n.text}
            </text>
          </>
        );
        return n.slug ? (
          // The Connections list is the way through for keyboard and screen reader.
          <Link key={n.key} href={`/heritage/${n.slug}`} tabIndex={-1} className="cursor-pointer hover:underline">
            {body}
          </Link>
        ) : (
          <g key={n.key}>{body}</g>
        );
      })}
    </svg>
  );
}

interface NeighbourhoodGraphProps {
  name: string;
  /** In the order the page lists them. */
  relations: RecordRelation[];
  groups?: RelationGroup[];
  related: RelatedRecord[];
}

/** The record, what it is linked to, and one hop further through what it shares. */
export function NeighbourhoodGraph({ name, relations, groups, related }: NeighbourhoodGraphProps) {
  const t = useT("recordSections.graph");
  const graph = neighbourhood(relations, groups, related);
  const drawn = graph.groups.reduce((sum, g) => sum + g.nodes.length, 0);
  if (drawn < 2) return null;
  const more = (count: number) => t("more", { count });
  return (
    <figure className="mx-0 mt-0 mb-6 border bg-surface-low p-3">
      <figcaption className="label-caps mb-2 flex items-center gap-2 text-muted-foreground">
        <HgIcon name="graph" className="size-4 text-brand-gold" aria-hidden />
        {t("caption")}
      </figcaption>
      <Drawing layout={NARROW} graph={graph} name={name} more={more} className="sm:hidden" />
      <Drawing layout={WIDE} graph={graph} name={name} more={more} className="hidden sm:block" />
    </figure>
  );
}
