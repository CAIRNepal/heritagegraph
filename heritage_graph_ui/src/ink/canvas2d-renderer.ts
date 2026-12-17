import { rasteriseMask, type Drop, type FigureFrame, type FigureResources, type InkRenderer } from "./renderer";

interface Fig {
  res: FigureResources;
  w: number;
  h: number;
  ink: HTMLCanvasElement; // cursor ink, low resolution, white on transparent
  mask: HTMLCanvasElement;
  tmp: HTMLCanvasElement;
}

const INK_SIDE = 160;

/** Fallback with the same interface as the GL renderer: no bleed pass, soft discs instead of noise-edged ones. */
export function createCanvas2DRenderer(canvas: HTMLCanvasElement): InkRenderer | null {
  const ctx = canvas.getContext("2d");
  return ctx ? new Canvas2DRenderer(canvas, ctx) : null;
}

class Canvas2DRenderer implements InkRenderer {
  readonly kind = "canvas2d" as const;
  private figures = new Map<string, Fig>();
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private css = "black";

  constructor(
    private canvas: HTMLCanvasElement,
    private ctx: CanvasRenderingContext2D,
  ) {}

  resize(width: number, height: number, dpr: number) {
    this.cssW = Math.max(1, width);
    this.cssH = Math.max(1, height);
    this.dpr = Math.min(dpr, 1.5);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
  }

  private build(fig: Fig) {
    const aspect = fig.res.viewBox[0] / fig.res.viewBox[1];
    fig.mask = rasteriseMask(fig.res.mask, fig.res.viewBox, fig.w, fig.h, this.dpr, 640);
    fig.tmp.width = fig.mask.width;
    fig.tmp.height = fig.mask.height;
    if (!fig.ink.width) {
      fig.ink.width = aspect >= 1 ? INK_SIDE : Math.round(INK_SIDE * aspect);
      fig.ink.height = aspect >= 1 ? Math.round(INK_SIDE / aspect) : INK_SIDE;
    }
  }

  addFigure(res: FigureResources, cssWidth: number, cssHeight: number) {
    const fig: Fig = {
      res,
      w: cssWidth,
      h: cssHeight,
      ink: document.createElement("canvas"),
      mask: document.createElement("canvas"),
      tmp: document.createElement("canvas"),
    };
    this.figures.set(res.id, fig);
    this.build(fig);
  }

  resizeFigure(id: string, cssWidth: number, cssHeight: number) {
    const fig = this.figures.get(id);
    if (!fig) return;
    fig.w = cssWidth;
    fig.h = cssHeight;
    this.build(fig);
  }

  clearFigure(id: string) {
    const fig = this.figures.get(id);
    if (!fig) return;
    fig.ink.getContext("2d")?.clearRect(0, 0, fig.ink.width, fig.ink.height);
  }

  setInk(rgb: readonly [number, number, number]) {
    this.css = `rgb(${rgb.map((v) => Math.round(v * 255)).join(",")})`;
  }
  setSeed() {}

  render(frames: FigureFrame[], drops: Drop[]) {
    for (const d of drops) {
      const fig = this.figures.get(d.figureId);
      if (!fig) continue;
      const c = fig.ink.getContext("2d")!;
      const x = d.u * fig.ink.width;
      const y = d.v * fig.ink.height;
      const r = d.radius * fig.ink.width * 1.4;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      // Only alpha matters here: the colour is replaced by the ink token when the figure is tinted.
      g.addColorStop(0, "white");
      g.addColorStop(0.55, "white");
      g.addColorStop(1, "transparent");
      c.fillStyle = g;
      c.globalAlpha = d.strength;
      c.fillRect(x - r, y - r, r * 2, r * 2);
      c.globalAlpha = 1;
    }

    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    for (const fr of frames) {
      const fig = this.figures.get(fr.id);
      if (!fig) continue;
      const { width: w, height: h } = fig.tmp;
      const c = fig.tmp.getContext("2d")!;
      c.globalCompositeOperation = "source-over";
      c.clearRect(0, 0, w, h);
      c.globalAlpha = fr.dormant * fr.bloom;
      c.fillStyle = "white";
      c.fillRect(0, 0, w, h);
      c.globalAlpha = 1;
      // Ink layers (cursor, scroll, settle) share the figure's fade; the dormant wash above does not.
      c.globalAlpha = fr.fade;
      c.drawImage(fig.ink, 0, 0, w, h);
      const front = fr.scroll;
      if (front > 0) {
        const grad = c.createLinearGradient(0, h, 0, 0);
        grad.addColorStop(0, "white");
        grad.addColorStop(Math.min(1, Math.max(0, front - 0.08)), "white");
        grad.addColorStop(Math.min(1, Math.max(0, front)), "transparent");
        c.fillStyle = grad;
        c.fillRect(0, 0, w, h);
      }
      if (fr.settle > 0) {
        c.globalAlpha = fr.settle * fr.fade;
        c.fillStyle = "white";
        c.fillRect(0, 0, w, h);
        c.globalAlpha = 1;
      }
      c.globalAlpha = 1;
      c.globalCompositeOperation = "destination-in";
      c.drawImage(fig.mask, 0, 0);
      c.globalCompositeOperation = "source-in";
      c.fillStyle = this.css;
      c.fillRect(0, 0, w, h);
      ctx.drawImage(fig.tmp, fr.rect.left, fr.rect.top, fr.rect.width, fr.rect.height);
    }
  }

  dispose() {
    this.figures.clear();
  }
}
