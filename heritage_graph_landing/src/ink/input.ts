import { dropRadius } from "./math";

export interface PointerSample {
  x: number;
  y: number;
  speed: number; // px per ms, smoothed
}

/** Smooths pointer speed and decides when a moving pointer should spawn another ink drop. */
export class PointerSampler {
  private last: { x: number; y: number; t: number } | null = null;
  private speed = 0;
  private sinceDrop = Infinity;

  reset() {
    this.last = null;
    this.speed = 0;
    this.sinceDrop = Infinity;
  }

  sample(x: number, y: number, t: number): PointerSample {
    if (this.last) {
      const dt = Math.max(1, t - this.last.t);
      const dist = Math.hypot(x - this.last.x, y - this.last.y);
      this.speed += (dist / dt - this.speed) * 0.35;
      this.sinceDrop += dist;
    }
    this.last = { x, y, t };
    return { x, y, speed: this.speed };
  }

  /** A drop is due after the pointer has travelled about a third of the drop radius. */
  takeDrop(speed: number): { radiusPx: number } | null {
    const radiusPx = dropRadius(speed);
    if (this.sinceDrop < radiusPx * 0.35) return null;
    this.sinceDrop = 0;
    return { radiusPx };
  }
}

/** Parse `#rgb` or `#rrggbb` (the computed value of the --ink token) to 0..1 channels. */
export function parseHex(value: string, fallback: [number, number, number] = [0.08, 0.075, 0.055]): [number, number, number] {
  const m = value.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return fallback;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
