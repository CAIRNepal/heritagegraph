/** Pure maths for the ink engine: no DOM, no GL, so it is unit-tested directly. */

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeOut = (t: number) => 1 - (1 - clamp(t)) ** 3;

/** Seeded PRNG (mulberry32) so `?inkSeed=42` gives identical noise and drops on every run. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Scroll fill progress, 0 to 1.
 * - `enter`: starts when the figure's top meets the viewport bottom, ends when its centre meets the
 *   viewport centre (for figures below the fold).
 * - `pass`: for figures already on screen at load; starts at the figure's resting position and ends
 *   once it has scrolled up by 90% of its own height, so scrolling past it fills it.
 */
export function scrollProgress(
  rect: Rect,
  viewportHeight: number,
  mode: "enter" | "pass",
  restTop = rect.top,
): number {
  if (mode === "pass") {
    const travelled = restTop - rect.top;
    return clamp(travelled / Math.max(1, rect.height * 0.9));
  }
  const start = viewportHeight;
  const end = viewportHeight / 2 - rect.height / 2;
  return clamp((start - rect.top) / Math.max(1, start - end));
}

/** Ink front height (0 = base, 1 = top) reached at scroll progress p. Matches the shader's `front`. */
export const scrollFrontHeight = (p: number) => clamp(p * 1.15 - 0.075, 0, 1.15);

/**
 * Move a figure's ink `fade` (1 = full, 0 = gone) toward `target` at a fixed rate, so a figure that
 * yields to the other takes `outSeconds` to dry away and, if drawn on again, `inSeconds` to come back.
 */
export function stepFade(fade: number, target: 0 | 1, dt: number, outSeconds = 1.6, inSeconds = 0.5): number {
  return target === 0 ? Math.max(0, fade - dt / outSeconds) : Math.min(1, fade + dt / inSeconds);
}

/** Ink drop radius in px: slow cursor, large drop; fast cursor, small one (speed in px per ms). */
export function dropRadius(speed: number): number {
  return lerp(90, 40, clamp(speed / 2));
}
