/**
 * Ink-sketch brush geometry for the World Heritage Tree. Every line is a filled polygon that swells
 * and tapers like a loaded brush, never an SVG stroke, so the drawing reads as ink rather than
 * vector clip-art. Output is deterministic (seeded), so the server and the client render the same
 * paths.
 */

export type Pt = readonly [number, number];

/** mulberry32: a small seeded PRNG. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n = 28): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
}

export function pointAt(points: readonly Pt[], t: number): Pt {
  const i = Math.min(points.length - 1, Math.max(0, Math.round(t * (points.length - 1))));
  return points[i];
}

interface BrushOptions {
  /** Width at the start and the end of the stroke. */
  w0: number;
  w1: number;
  seed: number;
  /** Pressure wobble, as a fraction of the width. */
  wob?: number;
  /** Length of the pointed taper at each end, as a fraction of the stroke. */
  taperIn?: number;
  taperOut?: number;
  /** Sideways jitter of the spine, in viewBox units. */
  jitter?: number;
  /**
   * Dry-brush edge: each side of the stroke frays on its own, with the odd notch where the brush
   * skipped, so the outline is broken rather than sealed. A fraction of the half-width.
   */
  rough?: number;
}

/** A brush stroke along a polyline, as a closed path. */
export function brush(points: readonly Pt[], o: BrushOptions): string {
  const rand = rng(o.seed);
  const n = points.length;
  const wob = o.wob ?? 0.18;
  const tin = o.taperIn ?? 0.04;
  const tout = o.taperOut ?? 0.22;
  const jitter = o.jitter ?? 0;
  const rough = o.rough ?? 0;
  // Low-frequency fray: random knots every few points, eased between, so each edge wanders and
  // skips like a dry brush instead of breaking into sawtooth.
  const knots = (n: number) => {
    const k = Array.from({ length: Math.ceil(n / 3) + 2 }, () => {
      const notch = rand() < 0.12 ? 1 - rough * 1.6 : 1;
      return (1 + rough * (rand() - 0.5) * 2) * notch;
    });
    return (i: number) => {
      const f = i / 3;
      const a = Math.floor(f);
      const t = f - a;
      const e = t * t * (3 - 2 * t);
      return k[a] + (k[a + 1] - k[a]) * e;
    };
  };
  const phase = rand() * Math.PI * 2;
  const freq = 2 + rand() * 3;
  const frayL = knots(n);
  const frayR = knots(n);
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(n - 1, i + 1)];
    let nx = -(b[1] - a[1]);
    let ny = b[0] - a[0];
    const len = Math.hypot(nx, ny) || 1;
    nx /= len;
    ny /= len;
    const ease = (x: number) => Math.sin((Math.min(1, x) * Math.PI) / 2);
    const taper = Math.min(tin > 0 ? ease(t / tin) : 1, tout > 0 ? ease((1 - t) / tout) : 1);
    const pressure = 1 + wob * Math.sin(t * freq * Math.PI + phase) + wob * 0.5 * (rand() - 0.5);
    const w = Math.max(0.35, (o.w0 + (o.w1 - o.w0) * t) * pressure * Math.max(0.08, taper)) / 2;
    const j = jitter * (rand() - 0.5);
    const [x, y] = points[i];
    // The shadow side (down-right) carries a little more ink than the lit side.
    const wl = w * 0.88 * (rough ? frayL(i) : 1);
    const wr = w * 1.12 * (rough ? frayR(i) : 1);
    left.push([x + nx * (wl + j), y + ny * (wl + j)]);
    right.push([x - nx * (wr - j), y - ny * (wr - j)]);
  }
  const all = [...left, ...right.reverse()];
  return `M${all.map(([x, y]) => `${r1(x)},${r1(y)}`).join("L")}Z`;
}

/** A smooth closed blob through jittered points around a centre, for canopy and leaf masses. */
export function blob(cx: number, cy: number, rx: number, ry: number, seed: number, k = 16, rough = 0.22): string {
  const rand = rng(seed);
  const pts: Pt[] = [];
  for (let i = 0; i < k; i++) {
    const a = (i / k) * Math.PI * 2;
    const f = 1 - rough / 2 + rand() * rough;
    pts.push([cx + Math.cos(a) * rx * f, cy + Math.sin(a) * ry * f]);
  }
  // Catmull-Rom through the points, as cubic Beziers.
  let d = `M${r1(pts[0][0])},${r1(pts[0][1])}`;
  for (let i = 0; i < k; i++) {
    const p0 = pts[(i - 1 + k) % k];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % k];
    const p3 = pts[(i + 2) % k];
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${r1(c1[0])},${r1(c1[1])} ${r1(c2[0])},${r1(c2[1])} ${r1(p2[0])},${r1(p2[1])}`;
  }
  return `${d}Z`;
}

/** Stipple dots scattered inside an ellipse, denser at the centre, as one path of tiny diamonds. */
export function stipple(cx: number, cy: number, rx: number, ry: number, count: number, seed: number): string {
  const rand = rng(seed);
  let d = "";
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.pow(rand(), 0.7);
    const x = cx + Math.cos(a) * rx * r;
    const y = cy + Math.sin(a) * ry * r;
    const s = 0.9 + rand() * 1.6;
    d += `M${r1(x)},${r1(y - s)}l${r1(s)},${r1(s)} ${r1(-s)},${r1(s)} ${r1(-s)},${r1(-s)}Z`;
  }
  return d;
}
