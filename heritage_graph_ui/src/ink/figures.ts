/**
 * Figure geometry. All subpaths wind the same way (clockwise on screen): the mask is one `nonzero`
 * fill, and overlapping subpaths of opposite winding would cancel into holes.
 *
 * Figure geometry. Each figure is one silhouette (`mask`, where ink may go) and optional inner line
 * work (`detail`), in a fixed viewBox. Strings such as labels and alt text come from the page, not
 * from here, so this file carries no user-visible copy.
 *
 * Both starter figures are original, schematic forms (a multi-roofed pagoda temple and a stupa). They
 * are placeholders for commissioned art; a heritage specialist should review any replacement.
 */

export interface FigureGeometry {
  id: string;
  viewBox: readonly [number, number];
  /** Silhouette. Every subpath is closed. */
  mask: string;
  /** Optional inner strokes drawn on top of the fill in the page background colour. */
  detail?: string;
  /** Where dormant ink first blooms and idle drops land, in 0..1 figure space. */
  seeds: ReadonlyArray<readonly [number, number]>;
}

const f = (n: number) => Math.round(n * 10) / 10;

function pagoda(): FigureGeometry {
  const W = 200;
  const H = 300;
  const cx = 100;
  let m = "";
  let d = "";
  // Plinth: three steps.
  const steps: Array<[number, number]> = [
    [150, 288],
    [132, 276],
    [116, 264],
  ];
  for (const [half, y] of steps) m += `M${cx - half / 1.5},${y}H${cx + half / 1.5}V${y + 12}H${cx - half / 1.5}Z`;
  // Five roofs, each with a recessed wall under it.
  const tiers = 5;
  let yb = 262;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const half = 88 - t * 48;
    const wallHalf = half * 0.56;
    const wallH = 20 - t * 4;
    const roofH = 28 - t * 5;
    const yWall = yb - wallH;
    m += `M${f(cx - wallHalf)},${f(yb)}V${f(yWall)}H${f(cx + wallHalf)}V${f(yb)}Z`;
    const yTop = yWall - roofH;
    // Eaves curl upward at both tips.
    m +=
      `M${f(cx - half)},${f(yWall - 6)}` +
      `L${f(cx - half * 0.3)},${f(yTop)}H${f(cx + half * 0.3)}` +
      `L${f(cx + half)},${f(yWall - 6)}` +
      `Q${f(cx + half * 0.85)},${f(yWall + 2)} ${f(cx + half * 0.62)},${f(yWall + 2)}` +
      `H${f(cx - half * 0.62)}` +
      `Q${f(cx - half * 0.85)},${f(yWall + 2)} ${f(cx - half)},${f(yWall - 6)}Z`;
    // Door and window strokes on the wall.
    d += `M${f(cx - wallHalf * 0.35)},${f(yb)}V${f(yWall + 5)}H${f(cx + wallHalf * 0.35)}V${f(yb)}`;
    yb = yTop + 2;
  }
  // Gajur: finial on the top roof.
  m += `M${cx - 6},${f(yb)}L${cx - 2},${f(yb - 14)}H${cx + 2}L${cx + 6},${f(yb)}Z`;
  m += `M${cx - 1.6},${f(yb - 14)}L${cx},${f(yb - 34)}L${cx + 1.6},${f(yb - 14)}Z`;
  return {
    id: "pagoda",
    viewBox: [W, H],
    mask: m,
    detail: d,
    seeds: [
      [0.5, 0.78],
      [0.5, 0.5],
      [0.35, 0.62],
      [0.66, 0.4],
    ],
  };
}

function stupa(): FigureGeometry {
  const W = 220;
  const H = 280;
  const cx = 110;
  let m = "";
  let d = "";
  // Three-tier plinth.
  m += `M${cx - 100},${H}V${H - 14}H${cx + 100}V${H}Z`;
  m += `M${cx - 84},${H - 14}V${H - 28}H${cx + 84}V${H - 14}Z`;
  m += `M${cx - 68},${H - 28}V${H - 42}H${cx + 68}V${H - 28}Z`;
  // Dome: a half disc.
  const domeY = H - 42;
  const r = 62;
  m += `M${cx - r},${domeY}A${r},${r - 6} 0 0 1 ${cx + r},${domeY}Z`;
  // Harmika: the square tower, with the eyes as strokes.
  const hTop = domeY - (r - 6) - 30;
  m += `M${cx - 24},${domeY - (r - 6) + 4}V${hTop}H${cx + 24}V${domeY - (r - 6) + 4}Z`;
  d += `M${cx - 14},${hTop + 14}h8M${cx + 6},${hTop + 14}h8M${cx - 1.5},${hTop + 17}v7`;
  // Spire: thirteen narrowing rings, then the umbrella and pinnacle.
  let y = hTop;
  for (let i = 0; i < 13; i++) {
    const half = 18 - i * 1.05;
    m += `M${f(cx - half)},${f(y)}L${f(cx - half + 0.9)},${f(y - 6)}H${f(cx + half - 0.9)}L${f(cx + half)},${f(y)}Z`;
    y -= 6;
  }
  m += `M${cx - 14},${f(y)}L${cx - 3},${f(y - 12)}H${cx + 3}L${cx + 14},${f(y)}Z`;
  m += `M${cx - 1.8},${f(y - 12)}L${cx},${f(y - 30)}L${cx + 1.8},${f(y - 12)}Z`;
  return {
    id: "stupa",
    viewBox: [W, H],
    mask: m,
    detail: d,
    seeds: [
      [0.5, 0.7],
      [0.5, 0.45],
      [0.3, 0.88],
      [0.7, 0.88],
    ],
  };
}

export const FIGURES: Record<string, FigureGeometry> = {
  pagoda: pagoda(),
  stupa: stupa(),
};

export type FigureId = keyof typeof FIGURES;
