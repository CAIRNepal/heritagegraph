import { BLEED_FRAG, COMPOSITE_FRAG, DROP_FRAG, QUAD_VERT } from "./shaders";
import { GRID } from "./fill-tracker";
import { rasteriseMask, type Drop, type FigureFrame, type FigureResources, type InkRenderer } from "./renderer";

const INK_SIDE = 192; // long side of each figure's ink texture

interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
}
interface FigureGL {
  res: FigureResources;
  mask: WebGLTexture;
  maskSize: [number, number];
  ink: [Target, Target];
  cur: 0 | 1;
  w: number;
  h: number;
  inkW: number;
  inkH: number;
}

type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };

/** One WebGL2 context for the whole stage. Returns null when WebGL2 is unavailable. */
export function createGLRenderer(canvas: HTMLCanvasElement, onLost: () => void, onRestored: () => void): InkRenderer | null {
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  return new GLRenderer(canvas, gl, onLost, onRestored);
}

class GLRenderer implements InkRenderer {
  readonly kind = "webgl" as const;
  private progs!: Record<"drop" | "bleed" | "composite", Prog>;
  private vao!: WebGLVertexArrayObject;
  private figures = new Map<string, FigureGL>();
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private ink: [number, number, number] = [0.08, 0.07, 0.05];
  private seed = 1;
  private lost = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private gl: WebGL2RenderingContext,
    onLost: () => void,
    onRestored: () => void,
  ) {
    canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.lost = true;
      onLost();
    });
    canvas.addEventListener("webglcontextrestored", () => {
      this.lost = false;
      this.init();
      for (const fig of this.figures.values()) {
        (fig as { mask: WebGLTexture | null }).mask = null;
        this.buildFigure(fig);
      }
      onRestored();
    });
    this.init();
  }

  private compile(vs: string, fs: string, names: string[]): Prog {
    const gl = this.gl;
    const mk = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader error");
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link error");
    const u: Prog["u"] = {};
    for (const n of ["uRect", ...names]) u[n] = gl.getUniformLocation(p, n);
    return { p, u };
  }

  private init() {
    const gl = this.gl;
    this.progs = {
      drop: this.compile(QUAD_VERT, DROP_FRAG, ["uSeed", "uStrength"]),
      bleed: this.compile(QUAD_VERT, BLEED_FRAG, ["uSrc", "uTexel", "uSeed", "uBleed"]),
      composite: this.compile(QUAD_VERT, COMPOSITE_FRAG, [
        "uCursorInk", "uMask", "uMaskTexel", "uSeed", "uScroll", "uDormant", "uBloom", "uSettle", "uFade", "uAspect", "uSeeds", "uInk",
      ]),
    };
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  private target(w: number, h: number): Target {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex, fbo };
  }

  private free(t: Target) {
    this.gl.deleteTexture(t.tex);
    this.gl.deleteFramebuffer(t.fbo);
  }

  private buildFigure(fig: FigureGL) {
    const gl = this.gl;
    const aspect = fig.res.viewBox[0] / fig.res.viewBox[1];
    fig.inkW = aspect >= 1 ? INK_SIDE : Math.round(INK_SIDE * aspect);
    fig.inkH = aspect >= 1 ? Math.round(INK_SIDE / aspect) : INK_SIDE;
    fig.ink = [this.target(fig.inkW, fig.inkH), this.target(fig.inkW, fig.inkH)];
    fig.cur = 0;
    // Re-seed from tracked ink (after context loss, or after a resize that kept the tracker).
    const bytes = fig.res.inkBytes?.();
    if (bytes) {
      gl.bindTexture(gl.TEXTURE_2D, fig.ink[0].tex);
      const small = new Uint8Array(fig.inkW * fig.inkH);
      for (let y = 0; y < fig.inkH; y++)
        for (let x = 0; x < fig.inkW; x++)
          small[y * fig.inkW + x] = bytes[Math.floor((y / fig.inkH) * GRID) * GRID + Math.floor((x / fig.inkW) * GRID)];
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, fig.inkW, fig.inkH, gl.RED, gl.UNSIGNED_BYTE, small);
    }
    this.uploadMask(fig);
  }

  private uploadMask(fig: FigureGL) {
    const gl = this.gl;
    const c = rasteriseMask(fig.res.mask, fig.res.viewBox, fig.w, fig.h, this.dpr);
    fig.maskSize = [c.width, c.height];
    if (!fig.mask) fig.mask = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, fig.mask);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  resize(width: number, height: number, dpr: number) {
    this.cssW = Math.max(1, width);
    this.cssH = Math.max(1, height);
    this.dpr = Math.min(dpr, 1.5);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
  }

  addFigure(res: FigureResources, cssWidth: number, cssHeight: number) {
    const fig = { res, w: cssWidth, h: cssHeight, cur: 0 } as FigureGL;
    this.figures.set(res.id, fig);
    this.buildFigure(fig);
  }

  resizeFigure(id: string, cssWidth: number, cssHeight: number) {
    const fig = this.figures.get(id);
    if (!fig || this.lost) return;
    fig.w = cssWidth;
    fig.h = cssHeight;
    this.uploadMask(fig);
  }

  clearFigure(id: string) {
    const fig = this.figures.get(id);
    if (!fig || this.lost) return;
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 1);
    for (const t of fig.ink) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  setInk(rgb: readonly [number, number, number]) {
    this.ink = [rgb[0], rgb[1], rgb[2]];
  }
  setSeed(seed: number) {
    this.seed = (seed % 997) / 97 + 0.31;
  }

  private rect(p: Prog, x: number, y: number, w: number, h: number) {
    this.gl.uniform4f(p.u.uRect, x, y, w, h);
  }

  private use(p: Prog) {
    this.gl.useProgram(p.p);
  }

  render(frames: FigureFrame[], drops: Drop[]) {
    if (this.lost) return;
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);

    // 1. Drop pass: MAX blend into each figure's ink texture.
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    this.use(this.progs.drop);
    for (const d of drops) {
      const fig = this.figures.get(d.figureId);
      if (!fig) continue;
      const t = fig.ink[fig.cur];
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.viewport(0, 0, fig.inkW, fig.inkH);
      const rx = d.radius * 5.6;
      const ry = rx * (fig.w / fig.h);
      gl.uniform1f(this.progs.drop.u.uSeed, this.seed);
      gl.uniform1f(this.progs.drop.u.uStrength, d.strength);
      this.rect(this.progs.drop, d.u * 2 - 1 - rx / 2, d.v * 2 - 1 - ry / 2, rx, ry);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    // 2. Bleed pass: ping-pong, only for figures still bleeding.
    gl.disable(gl.BLEND);
    this.use(this.progs.bleed);
    for (const fr of frames) {
      const fig = this.figures.get(fr.id);
      if (!fig || !fr.bleed) continue;
      const src = fig.ink[fig.cur];
      const dst = fig.ink[fig.cur ^ 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      gl.viewport(0, 0, fig.inkW, fig.inkH);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform1i(this.progs.bleed.u.uSrc, 0);
      gl.uniform2f(this.progs.bleed.u.uTexel, 1 / fig.inkW, 1 / fig.inkH);
      gl.uniform1f(this.progs.bleed.u.uSeed, this.seed);
      gl.uniform1f(this.progs.bleed.u.uBleed, 1);
      this.rect(this.progs.bleed, -1, -1, 2, 2);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      fig.cur = (fig.cur ^ 1) as 0 | 1;
    }

    // 3. Composite pass to the canvas, premultiplied.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    this.use(this.progs.composite);
    const c = this.progs.composite;
    gl.uniform3f(c.u.uInk, ...this.ink);
    gl.uniform1f(c.u.uSeed, this.seed);
    for (const fr of frames) {
      const fig = this.figures.get(fr.id);
      if (!fig) continue;
      const { rect } = fr;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fig.ink[fig.cur].tex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, fig.mask);
      gl.uniform1i(c.u.uCursorInk, 0);
      gl.uniform1i(c.u.uMask, 1);
      gl.uniform2f(c.u.uMaskTexel, 1 / fig.maskSize[0], 1 / fig.maskSize[1]);
      gl.uniform1f(c.u.uScroll, fr.scroll);
      gl.uniform1f(c.u.uDormant, fr.dormant);
      gl.uniform1f(c.u.uBloom, fr.bloom);
      gl.uniform1f(c.u.uSettle, fr.settle);
      gl.uniform1f(c.u.uFade, fr.fade);
      gl.uniform1f(c.u.uAspect, rect.width / rect.height);
      const seeds = new Float32Array(8);
      for (let i = 0; i < 4; i++) {
        const s = fr.seeds[i % fr.seeds.length];
        seeds[i * 2] = s[0];
        seeds[i * 2 + 1] = s[1];
      }
      gl.uniform2fv(c.u.uSeeds, seeds);
      this.rect(
        c,
        (rect.left / this.cssW) * 2 - 1,
        1 - ((rect.top + rect.height) / this.cssH) * 2,
        (rect.width / this.cssW) * 2,
        (rect.height / this.cssH) * 2,
      );
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  dispose() {
    for (const fig of this.figures.values()) {
      this.free(fig.ink[0]);
      this.free(fig.ink[1]);
      this.gl.deleteTexture(fig.mask);
    }
    this.figures.clear();
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
