/** Pure logic for the drifting thread field behind the hero: generation, wrap and hit-testing. */
import { clamp, createRng } from "./math";

export interface GraphNode {
  x: number; // px in the tile, before drift
  y: number;
  r: number;
  hub: boolean;
  phase: number; // bob phase, radians
  amp: number; // bob amplitude, px
}

export interface Graph {
  nodes: GraphNode[];
  edges: Array<[number, number]>;
  /** Neighbour lists, by node index. */
  adj: number[][];
  /** Tile width: the field wraps over this distance, wider than the stage so the seam is off screen. */
  tile: number;
  /** Per-edge entrance delay, 0..1. */
  delay: number[];
}

export const WRAP_MARGIN = 120;

/** Node count scales with area: about 110 on a desktop hero, about 50 on a phone. */
export function nodeCount(width: number, height: number): number {
  return Math.round(clamp((width * height) / 4800, 40, 150));
}

/** Signed shortest horizontal distance on a ring of length `tile`. */
export function wrapDelta(dx: number, tile: number): number {
  const m = ((dx % tile) + tile) % tile;
  return m > tile / 2 ? m - tile : m;
}

/** Screen x of a tile coordinate after `offset` of drift; the result runs from -WRAP_MARGIN to tile - WRAP_MARGIN. */
export function wrapX(x: number, offset: number, tile: number): number {
  return ((((x + offset) % tile) + tile) % tile) - WRAP_MARGIN;
}

/**
 * A loose constellation: jittered-grid points (so nothing clumps) joined to their two or three nearest
 * neighbours, measured across the wrap so the field tiles without a seam.
 */
export function generateGraph(seed: number, width: number, height: number): Graph {
  const rng = createRng(seed ^ 0x9e3779b9);
  const tile = Math.max(1, width + WRAP_MARGIN * 2);
  const n = nodeCount(width, height);
  const rows = Math.max(2, Math.round(Math.sqrt((n * height) / tile)));
  const cols = Math.max(2, Math.ceil(n / rows));
  const nodes: GraphNode[] = [];
  for (let i = 0; i < rows * cols && nodes.length < n; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    const hub = rng() < 0.16;
    nodes.push({
      x: ((c + 0.15 + rng() * 0.7) / cols) * tile,
      y: height * (0.08 + 0.84 * ((r + 0.15 + rng() * 0.7) / rows)),
      r: hub ? 3.2 : 1.5 + rng() * 0.9,
      hub,
      phase: rng() * Math.PI * 2,
      amp: 2 + rng() * 4,
    });
  }
  const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const seen = new Set<string>();
  const edges: Array<[number, number]> = [];
  nodes.forEach((a, i) => {
    const k = a.hub ? 4 : 3;
    const near = nodes
      .map((b, j) => ({ j, d: j === i ? Infinity : Math.hypot(wrapDelta(b.x - a.x, tile), b.y - a.y) }))
      .sort((p, q) => p.d - q.d)
      .slice(0, k);
    for (const { j } of near) {
      const id = key(i, j);
      if (seen.has(id)) continue;
      seen.add(id);
      edges.push([i, j]);
    }
  });
  const adj = nodes.map(() => [] as number[]);
  for (const [a, b] of edges) {
    adj[a].push(b);
    adj[b].push(a);
  }
  return { nodes, edges, adj, tile, delay: edges.map(() => rng()) };
}

export const REPEL_RADIUS = 190;
export const REPEL_PUSH = 110;

/**
 * Where a node wants to sit, relative to its resting spot, so it keeps clear of the pointer: pushed straight
 * away from it, hardest when close. A node at the pointer ends up REPEL_PUSH px away and the push dies out at
 * REPEL_RADIUS, so the pointer always sits in a bubble of empty space and a node never jumps past it.
 * `angle` picks the direction for a node exactly under the pointer.
 */
export function repelTarget(x: number, y: number, px: number, py: number, angle = 0, radius = REPEL_RADIUS, push = REPEL_PUSH): [number, number] {
  const d = Math.hypot(x - px, y - py);
  if (d >= radius) return [0, 0];
  const mag = push * (1 - d / radius) ** 1.6;
  if (d < 0.5) return [Math.cos(angle) * mag, Math.sin(angle) * mag];
  return [((x - px) / d) * mag, ((y - py) / d) * mag];
}

/** 1 away from the text, 0 over it, with a soft feather. `quiet` rects are in stage px. */
export function quietFactor(x: number, y: number, quiet: ReadonlyArray<{ left: number; top: number; right: number; bottom: number }>, feather = 56): number {
  let f = 1;
  for (const q of quiet) {
    const dx = Math.max(q.left - x, 0, x - q.right);
    const dy = Math.max(q.top - y, 0, y - q.bottom);
    const d = Math.hypot(dx, dy);
    f = Math.min(f, clamp(d / feather));
  }
  return f * f * (3 - 2 * f);
}
