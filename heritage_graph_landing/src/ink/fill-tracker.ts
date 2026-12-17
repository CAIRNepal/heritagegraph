import { clamp, scrollFrontHeight } from "./math";

/** Coverage cells per side. 64x64 matches the plan's readback resolution, tracked on the CPU. */
export const GRID = 64;
export const COMPLETE_AT = 0.85;
/** Cursor ink on one figure beyond this fraction makes the other figure yield (dry away). */
export const TAKEOVER_AT = 0.06;

/**
 * Tracks how much of a figure's mask is inked, on a small CPU grid, so the renderer never stalls on a
 * GPU readback. Cursor drops stamp discs (slightly enlarged to stand in for the bleed pass); scroll
 * contributes the ink front. Coverage is measured inside the mask only.
 */
export class FillTracker {
  readonly ink = new Float32Array(GRID * GRID);
  private maskCells: Uint8Array = new Uint8Array(GRID * GRID).fill(1);
  private maskCount = GRID * GRID;

  /** `mask` is a GRID x GRID array where non-zero means inside the figure. */
  setMask(mask: Uint8Array) {
    this.maskCells = mask;
    this.maskCount = Math.max(1, mask.reduce((n, v) => n + (v ? 1 : 0), 0));
  }

  /** True when a mask cell lies within `radius` (fraction of figure width) of the point. */
  isNearMask(u: number, v: number, radius: number): boolean {
    const r = Math.max(1, radius * GRID);
    const cx = u * GRID;
    const cy = v * GRID;
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(GRID - 1, Math.ceil(cy + r)); y++)
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(GRID - 1, Math.ceil(cx + r)); x++)
        if (this.maskCells[y * GRID + x] && Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r) return true;
    return false;
  }

  /** Stamp a drop. `u`,`v` are 0..1 in figure space; `radius` is a fraction of figure width. */
  stamp(u: number, v: number, radius: number, strength = 1) {
    const r = radius * 1.25 * GRID;
    const cx = u * GRID;
    const cy = v * GRID;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(GRID - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(GRID - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
        if (d > 1) continue;
        const i = y * GRID + x;
        this.ink[i] = Math.max(this.ink[i], strength * (1 - d * d * 0.5));
      }
    }
  }

  /** Fraction (0..1) of mask cells carrying visible ink, counting scroll ink at progress `p`. */
  coverage(scroll: number): number {
    const front = scrollFrontHeight(scroll);
    let covered = 0;
    for (let y = 0; y < GRID; y++) {
      const height = 1 - (y + 0.5) / GRID;
      const scrolled = height <= front - 0.04;
      for (let x = 0; x < GRID; x++) {
        const i = y * GRID + x;
        if (this.maskCells[i] && (scrolled || this.ink[i] >= 0.5)) covered++;
      }
    }
    return clamp(covered / this.maskCount);
  }

  /** Forget all cursor ink, for a figure that has dried away. */
  reset() {
    this.ink.fill(0);
  }

  /** Ink grid as bytes, for re-seeding a texture after a lost WebGL context. */
  toBytes(): Uint8Array {
    const out = new Uint8Array(GRID * GRID);
    for (let i = 0; i < out.length; i++) out[i] = Math.round(clamp(this.ink[i]) * 255);
    return out;
  }
}

export type FigureState = "dormant" | "filling" | "complete" | "revealed";

/** Next state for a figure given its coverage; `complete` and `revealed` never regress. */
export function nextState(current: FigureState, coverage: number): FigureState {
  if (current === "complete" || current === "revealed") return current;
  if (coverage >= COMPLETE_AT) return "complete";
  return coverage > 0.02 ? "filling" : "dormant";
}
