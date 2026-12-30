import { T } from "@/components/T";
import { cn } from "@/lib/utils";
import { BRANCH_FIGURES } from "./branch-figures";
import { blob, brush, cubic, pointAt, rng, stipple, type Pt } from "./brush";
import {
  CLUSTERS,
  FORK_Y,
  GRAFTS,
  GROUND_Y,
  PLATE_H,
  PLATE_W,
  TREE_VIEWBOX,
  TRUNK_X,
  bezierAt,
  branchEnd,
  branchFeed,
  branchOrigin,
  clusterByKey,
  scaffold,
  type Cluster,
  type Graft,
} from "./tree-data";

/*
 * The World Heritage Tree, drawn in ink. A server component: every brush path is computed here, so
 * the client receives finished SVG and no drawing code. Parts carry `data-tree-part`; the slider
 * sets `data-state` (rest, lit, dim) on them to ink one branch and wash the rest to 20%.
 *
 * Form: a banyan is wider than it is tall. A short trunk of braided, fused roots divides at the
 * fork into scaffold limbs that spread under a broad crown; prop roots drop from the limbs to the
 * ground and become new trunks. Every edge is a frayed brush polygon, never an SVG stroke, and the
 * tones are the ink scale only (100, 75, 45 and 20%).
 */

const [W, H] = TREE_VIEWBOX;
const PART = "transition-opacity duration-[900ms] ease-out motion-reduce:duration-0";
/*
 * Dimming is an opaque tint, not opacity: each part sets `--tc` (its ink colour) and its paths fill
 * with it, so dimmed parts that overlap never stack into darker blocks.
 */
const TINTED = "[--tc:var(--ink)]";
const INK = "fill-[var(--tc)] transition-[fill] duration-[900ms] ease-out motion-reduce:duration-0";
const DIM_20 = "data-[state=dim]:[--tc:color-mix(in_oklab,var(--ink)_20%,var(--background))]";
const DIM_45 = "data-[state=dim]:[--tc:color-mix(in_oklab,var(--ink)_45%,var(--background))]";
const FIG_SCALE = 0.9;

/** Thread lanes for grafts between branches on the same side, so parallel threads never overlap. */
const LANES: Record<number, number> = { 3: 0, 5: 0, 1: 1, 4: 2, 11: 0, 9: 0, 10: 1, 6: 2 };

function limbPoints(c: Cluster): Pt[] {
  const [ox, oy] = branchOrigin(c);
  const [ex, ey] = branchEnd(c);
  if (c.side === "top") return cubic([ox, oy], [ox - 26, oy - 160], [ex + 24, ey + 190], [ex, ey], 44);
  const rand = rng(300 + Math.round(c.plate[1]) * (c.side === "right" ? 3 : 5));
  const dx = ex - ox;
  const dy = ey - oy;
  return cubic(
    [ox, oy],
    [ox + dx * (0.32 + rand() * 0.1), oy + dy * 0.05 - 24 - rand() * 26],
    [ox + dx * (0.66 + rand() * 0.1), ey + 28 + rand() * 24],
    [ex, ey],
    44,
  );
}

/** The lit path: from the fork along the feeding scaffold, then out along the branch to its plate. */
function feedPoints(c: Cluster): Pt[] {
  const limb = limbPoints(c);
  const feed = branchFeed(c);
  if (!feed) return limb;
  const steps = Math.max(4, Math.round(feed.t * 24));
  const lead: Pt[] = [];
  for (let i = 0; i < steps; i++) lead.push(bezierAt(feed.bezier, (i / steps) * feed.t));
  // Start inside the trunk, so the lit limb grows out of the wood instead of ending square.
  const root: Pt = [TRUNK_X + (lead[0][0] - TRUNK_X) * 0.35, lead[0][1] + 28];
  return [root, ...lead, ...limb];
}

function Branch({ c, index }: { c: Cluster; index: number }) {
  const seed = 1000 + index * 97;
  const rand = rng(seed);
  const pts = limbPoints(c);
  const dir = c.side === "right" ? 1 : c.side === "left" ? -1 : 0;
  const limb = brush(pts, { w0: c.side === "top" ? 30 : 26, w1: 6, seed, taperIn: 0, taperOut: 0.12, wob: 0.16, jitter: 1.2, rough: 0.22 });

  // Two twigs reaching up into the crown, so the limb reads as wood, not a pipe.
  const twigs = [0.4, 0.72].map((t, i) => {
    const [x, y] = pointAt(pts, t);
    const len = 46 + rand() * 34;
    const out = dir === 0 ? (i === 0 ? -1 : 1) : dir;
    return brush(
      cubic([x, y], [x + out * len * 0.25, y - len * 0.55], [x + out * len * 0.6, y - len * 0.85], [x + out * len * 0.9, y - len], 12),
      { w0: 8, w1: 1, seed: seed + 11 + i, taperIn: 0, taperOut: 0.5, wob: 0.2, rough: 0.25 },
    );
  });

  // Fine hanging aerial roots: new trunks in waiting.
  const roots =
    c.side === "top"
      ? []
      : [0.28, 0.46, 0.64].map((t, i) => {
          const [x, y] = pointAt(pts, t);
          const len = 34 + rand() * 46;
          const sway = (rand() - 0.5) * 8;
          return brush(cubic([x, y + 3], [x + sway, y + len * 0.4], [x - sway, y + len * 0.7], [x + sway * 0.5, y + len], 10), {
            w0: 2.4,
            w1: 0.5,
            seed: seed + 40 + i,
            taperIn: 0,
            taperOut: 0.4,
            wob: 0.3,
          });
        });

  const leaves = [0.5, 0.82]
    .map((t, i) => {
      const [x, y] = pointAt(pts, t);
      return stipple(x - dir * 8, y - 22, dir === 0 ? 40 : 66, 24, 36, seed + 70 + i);
    })
    .join("");

  const [px, py] = c.plate;
  const fig = BRANCH_FIGURES[c.figure];
  const plateTop = py - PLATE_H / 2;
  const figSize = 64 * FIG_SCALE;
  const figX = c.side === "top" ? px - PLATE_W / 2 - 12 - figSize : px - figSize / 2;
  const figY = c.side === "top" ? py - figSize / 2 - 2 : plateTop - 4 - figSize;

  return (
    <g data-tree-part="branch" data-cluster={c.key} className={cn("group/branch", TINTED, DIM_20)}>
      <path d={leaves} className={INK} opacity={0.8} />
      {roots.map((d, i) => (
        <path key={i} d={d} className={INK} opacity={0.75} />
      ))}
      <path d={limb} className={INK} />
      {twigs.map((d, i) => (
        <path key={i} d={d} className={INK} />
      ))}
      <g transform={`translate(${figX} ${figY}) scale(${FIG_SCALE})`}>
        <g transform={fig.transform}>
          <path d={fig.d} fillRule={fig.rule} className={INK} />
        </g>
      </g>
      <a
        href={`#${c.slug}`}
        className={cn(PART, "group/plate outline-none group-data-[state=dim]/branch:opacity-35 group-data-[overview=true]/stage:max-lg:hidden")}
        data-plate
      >
        <rect
          x={px - PLATE_W / 2}
          y={plateTop}
          width={PLATE_W}
          height={PLATE_H}
          className="fill-background stroke-ink transition-[stroke] group-hover/plate:stroke-foreground"
          strokeWidth={1.4}
        />
        <rect
          x={px - PLATE_W / 2 - 6}
          y={plateTop - 6}
          width={PLATE_W + 12}
          height={PLATE_H + 12}
          className="fill-none stroke-foreground opacity-0 group-focus-visible/plate:opacity-100"
          strokeWidth={3}
        />
        <text x={px} y={py + 8.5} textAnchor="middle" className="fill-foreground font-sans text-[24px] font-semibold">
          <T k={`tree.clusters.${c.key}.short`} />
        </text>
      </a>
    </g>
  );
}

/** Graft threads run between branch tips through the crown, not around the outside of the tree. */
function graftPath(g: Graft): { d: string; knot?: Pt } {
  if (g.joins.length === 1) {
    // The knot sits on the branch; where the branch is only a stub off its scaffold (Nile), it moves
    // back onto the scaffold so it never crowds the plate.
    const c = clusterByKey(g.joins[0]);
    const limb = limbPoints(c);
    const chord = Math.hypot(limb[limb.length - 1][0] - limb[0][0], limb[limb.length - 1][1] - limb[0][1]);
    const feed = branchFeed(c);
    const [x, y] = chord < 150 && feed ? bezierAt(feed.bezier, feed.t * 0.62) : pointAt(limb, 0.42);
    return { d: "", knot: [x, y] };
  }
  const a = clusterByKey(g.joins[0]);
  const b = clusterByKey(g.joins[1]);
  const lane = LANES[g.n] ?? 0;
  // Each thread binds the two limbs inside the crown, near the middle of each branch.
  const at = 0.5 + lane * 0.08;
  const [ax, ay] = pointAt(limbPoints(a), at);
  const [bx, by] = pointAt(limbPoints(b), at);
  if (a.side !== b.side) {
    // Graft 8 crosses the trunk itself: a sagging thread from limb to limb, knotted at the fork.
    // It sags well below the horizontal limbs, across the braided trunk.
    const sag = FORK_Y + 230;
    return { d: `M${ax},${ay}Q${TRUNK_X},${sag} ${bx},${by}`, knot: [TRUNK_X, (ay + by) / 4 + sag / 2] };
  }
  const dir = a.side === "right" ? 1 : -1;
  const bow = 34 + lane * 22;
  return { d: `M${ax},${ay}C${ax + dir * bow},${ay + (by - ay) * 0.3} ${bx + dir * bow},${by - (by - ay) * 0.3} ${bx},${by}` };
}

function GraftLine({ g }: { g: Graft }) {
  const { d, knot } = graftPath(g);
  return (
    <g
      data-tree-part="graft"
      data-clusters={g.joins.join(" ")}
      className={cn(PART, "data-[state=dim]:opacity-10 data-[state=lit]:opacity-100 data-[state=lit]:delay-500")}
    >
      {d && (
        <path d={d} className="fill-none stroke-primary" strokeWidth={3} strokeDasharray={g.line === "dashed" ? "10 6" : undefined} />
      )}
      {knot && (
        <>
          <circle cx={knot[0]} cy={knot[1]} r={10} className="fill-background stroke-primary" strokeWidth={3} />
          <circle cx={knot[0]} cy={knot[1]} r={3.6} className="fill-primary" />
        </>
      )}
    </g>
  );
}

const ROUTES = [
  { dx: -440, k: "atlantic" },
  { dx: -230, k: "sahara" },
  { dx: 0, k: "silkRoads" },
  { dx: 230, k: "indianOcean" },
  { dx: 440, k: "pacific" },
] as const;

function Trunk() {
  const trunkTop = FORK_Y + 24;
  // The body of the trunk at 45% ink: the braided strands sit on it, and the slivers between them
  // read as depth rather than a solid pillar.
  const core = brush(cubic([TRUNK_X, GROUND_Y + 4], [TRUNK_X + 8, 790], [TRUNK_X - 8, 690], [TRUNK_X, trunkTop - 20], 30), {
    w0: 236,
    w1: 150,
    seed: 7,
    taperIn: 0,
    taperOut: 0,
    wob: 0.04,
    rough: 0.08,
  });
  const strands = [-112, -76, -38, 0, 38, 76, 112].map((x0, i) => {
    const rand = rng(60 + i);
    const phase = rand() * Math.PI * 2;
    const pts: Pt[] = [];
    for (let k = 0; k <= 44; k++) {
      const t = k / 44;
      const y = GROUND_Y + 2 - t * (GROUND_Y + 2 - trunkTop + 10);
      const spread = x0 * (1 - t * 0.36);
      const twist = Math.sin(t * Math.PI * (1.4 + rand() * 0.6) + phase) * 14;
      pts.push([TRUNK_X + spread + twist, y]);
    }
    return brush(pts, { w0: 36, w1: 24, seed: 70 + i, taperIn: 0, taperOut: 0.08, wob: 0.18, jitter: 2, rough: 0.28 });
  });
  const limbs = (["left", "right"] as const).flatMap((side) =>
    (["upper", "lower"] as const).map((which, i) => {
      const pts = cubic(...scaffold(side, which), 44);
      return brush(pts, {
        w0: which === "upper" ? 70 : 64,
        w1: 22,
        seed: 90 + i + (side === "left" ? 10 : 0),
        taperIn: 0,
        taperOut: 0.06,
        wob: 0.12,
        jitter: 1.5,
        rough: 0.24,
      });
    }),
  );
  // Prop roots: dropped from the limbs, thickening as they reach the ground, each a trunk in waiting.
  const PROPS = {
    left: [
      ["lower", 0.36, 7],
      ["lower", 0.84, -5],
      ["upper", 0.78, 12],
    ],
    right: [
      ["lower", 0.55, -9],
      ["lower", 0.97, 6],
      ["upper", 0.93, -4],
    ],
  } as const;
  const props = (["left", "right"] as const).flatMap((side) =>
    PROPS[side].map(([which, t, sway], i) => {
      const [x, y] = bezierAt(scaffold(side, which), t);
      const pts = cubic([x, y + 8], [x + sway, y + (GROUND_Y - y) * 0.35], [x - sway * 0.5, y + (GROUND_Y - y) * 0.7], [x + sway * 0.3, GROUND_Y], 24);
      return brush(pts, { w0: 4, w1: i === 2 ? 11 : 15 + (side === "left" ? 2 : -1), seed: 120 + i + (side === "left" ? 10 : 0), taperIn: 0.1, taperOut: 0, wob: 0.22, rough: 0.3 });
    }),
  );
  const flares = [-1, 1].flatMap((d, j) =>
    [0, 1].map((i) => {
      const dx = d * (150 + i * 150);
      return brush(cubic([TRUNK_X + d * (70 + i * 30), GROUND_Y - 26], [TRUNK_X + dx * 0.5, GROUND_Y - 2], [TRUNK_X + dx * 0.85, GROUND_Y + 4], [TRUNK_X + dx, GROUND_Y + 8], 16), {
        w0: 34 - i * 8,
        w1: 2,
        seed: 20 + i + j * 4,
        taperIn: 0,
        taperOut: 0.4,
        wob: 0.2,
        rough: 0.3,
      });
    }),
  );
  const ground = [0, 1, 2].map((i) =>
    brush(
      [
        [300 + i * 50, GROUND_Y + 4 + i * 5],
        [TRUNK_X, GROUND_Y + 8 + i * 4],
        [1300 - i * 40, GROUND_Y + 3 + i * 6],
      ],
      { w0: 3, w1: 1.2, seed: 50 + i, taperIn: 0.2, taperOut: 0.3, wob: 0.5, rough: 0.4 },
    ),
  );
  return (
    <g data-tree-part="trunk" className={cn(TINTED, DIM_45)}>
      {ground.map((d, i) => (
        <path key={i} d={d} className={INK} opacity={0.45} />
      ))}
      <path d={core} className={INK} opacity={0.45} />
      {props.map((d, i) => (
        <path key={i} d={d} className={INK} />
      ))}
      {flares.map((d, i) => (
        <path key={i} d={d} className={INK} />
      ))}
      {strands.map((d, i) => (
        <path key={i} d={d} className={INK} />
      ))}
      {limbs.map((d, i) => (
        <path key={i} d={d} className={INK} />
      ))}
      {ROUTES.map(({ dx, k }) => (
        <text
          key={k}
          x={TRUNK_X + dx}
          y={928}
          textAnchor="middle"
          className="fill-muted-foreground font-sans text-[22px] uppercase tracking-[0.08em] group-data-[overview=true]/stage:max-sm:hidden"
        >
          <T k={`tree.roots.${k}`} />
        </text>
      ))}
    </g>
  );
}

function Crown() {
  // Ink-wash lobes (20% and 45% tones) under the stipple give the crown its mass.
  const washes = [
    { d: blob(800, 330, 520, 200, 3, 22, 0.24), o: 0.05 },
    { d: blob(800, 300, 330, 130, 6, 14, 0.3), o: 0.035 },
  ];
  const mid = stipple(800, 330, 510, 200, 640, 9);
  const dense =
    stipple(560, 360, 190, 90, 90, 10) +
    stipple(1040, 360, 190, 90, 90, 11) +
    stipple(800, 220, 220, 80, 80, 13) +
    stipple(800, 450, 260, 70, 70, 14);
  const flecks = stipple(800, 470, 760, 440, 12, 12);
  return (
    <g data-tree-part="canopy" className={cn(TINTED, DIM_20)}>
      {washes.map(({ d, o }, i) => (
        <path key={i} d={d} className={INK} opacity={o} />
      ))}
      <path d={mid} className={INK} opacity={0.45} />
      <path d={dense} className={INK} opacity={0.75} />
      <path d={flecks} className={INK} opacity={0.35} />
    </g>
  );
}

/** One full-ink path per branch, from the fork to the plate, shown only for the lit branch. */
function Feed({ c, index }: { c: Cluster; index: number }) {
  const d = brush(feedPoints(c), { w0: c.side === "top" ? 34 : 44, w1: 6, seed: 2000 + index, taperIn: 0.07, taperOut: 0.08, wob: 0.14, rough: 0.2 });
  return (
    <path
      d={d}
      data-tree-part="feed"
      data-cluster={c.key}
      className={cn(PART, "fill-ink opacity-0 data-[state=lit]:opacity-100")}
    />
  );
}

export function BanyanTree() {
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="block h-full w-full select-none"
      role="group"
      aria-labelledby="hgt-title"
      preserveAspectRatio="xMidYMid meet"
    >
      <Crown />
      <Trunk />
      {CLUSTERS.map((c, i) => (
        <Branch key={c.key} c={c} index={i} />
      ))}
      {CLUSTERS.map((c, i) => (
        <Feed key={c.key} c={c} index={i} />
      ))}
      {GRAFTS.map((g) => (
        <GraftLine key={g.n} g={g} />
      ))}
    </svg>
  );
}
