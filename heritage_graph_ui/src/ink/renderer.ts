import type { Rect } from "./math";

/** What the engine tells a renderer to draw for one figure this frame. */
export interface FigureFrame {
  id: string;
  /** Rect in CSS px relative to the stage. */
  rect: Rect;
  scroll: number; // ink front height from the base, 0..1.15
  dormant: number; // 0..1 level of the dormant wash
  bloom: number; // 0..1 bloom-in progress
  settle: number; // 0..1 settle to solid
  fade: number; // 1 = full ink, 0 = dried away (the wash stays)
  bleed: boolean;
  seeds: ReadonlyArray<readonly [number, number]>;
}

export interface Drop {
  figureId: string;
  u: number; // 0..1 in figure space
  v: number;
  radius: number; // fraction of figure width
  strength: number;
}

export interface FigureResources {
  id: string;
  mask: string; // SVG path data
  viewBox: readonly [number, number];
  /** Previously tracked ink, used to re-seed after a lost context. */
  inkBytes?: () => Uint8Array;
}

/** Same interface for the WebGL2 and Canvas2D renderers. */
export interface InkRenderer {
  readonly kind: "webgl" | "canvas2d";
  resize(width: number, height: number, dpr: number): void;
  addFigure(res: FigureResources, cssWidth: number, cssHeight: number): void;
  resizeFigure(id: string, cssWidth: number, cssHeight: number): void;
  /** Wipe a figure's cursor ink. */
  clearFigure(id: string): void;
  setInk(rgb: readonly [number, number, number]): void;
  setSeed(seed: number): void;
  render(frames: FigureFrame[], drops: Drop[]): void;
  dispose(): void;
}

/** Rasterise a mask path to a single-channel-in-red canvas of at most `maxSide` px on the long side. */
export function rasteriseMask(
  mask: string,
  viewBox: readonly [number, number],
  cssWidth: number,
  cssHeight: number,
  dpr: number,
  maxSide = 768,
): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(cssWidth * dpr, cssHeight * dpr));
  const w = Math.max(8, Math.round(cssWidth * dpr * scale));
  const h = Math.max(8, Math.round(cssHeight * dpr * scale));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (ctx) {
    ctx.scale(w / viewBox[0], h / viewBox[1]);
    ctx.fillStyle = "white";
    ctx.fill(new Path2D(mask));
  }
  return c;
}
