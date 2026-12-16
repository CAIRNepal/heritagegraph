import { createCanvas2DRenderer } from "./canvas2d-renderer";
import { COMPLETE_AT, FillTracker, GRID, nextState, TAKEOVER_AT, type FigureState } from "./fill-tracker";
import type { FigureGeometry } from "./figures";
import { createGLRenderer } from "./gl-renderer";
import { parseHex, PointerSampler } from "./input";
import { clamp, createRng, easeOut, scrollFrontHeight, scrollProgress, stepFade } from "./math";
import type { Drop, FigureFrame, InkRenderer } from "./renderer";

export interface EngineOptions {
  container: HTMLElement;
  canvas: HTMLCanvasElement;
  seed?: number;
  /** Force a renderer, for tests and QA: `?inkRenderer=canvas2d`. */
  forceRenderer?: "webgl" | "canvas2d";
  onState?: (id: string, state: FigureState) => void;
}

export interface FigureRegistration {
  geometry: FigureGeometry;
  el: HTMLElement;
  scrollMode: "enter" | "pass";
}

interface FigureRec extends FigureRegistration {
  tracker: FillTracker;
  state: FigureState;
  rect: { left: number; top: number; width: number; height: number };
  restTop: number;
  progress: number; // smoothed scroll progress
  bloomStart: number;
  settleStart: number | null;
  bleedUntil: number;
  lastCoverageAt: number;
  /** 1 = full ink, 0 = dried away. Eases toward `fadeTarget`, which the other figure's drawing sets to 0. */
  fade: number;
  fadeTarget: 0 | 1;
  /** Once a figure has dried away, scroll no longer refills it: only the cursor draws it again. */
  scrollMuted: boolean;
  /** The mouse is over this figure now; ink dries away when it leaves. */
  hovered: boolean;
}

const DORMANT_LEVEL = 0.2;
const BLOOM_MS = 1200;
const SETTLE_MS = 800;
const IDLE_AFTER = 4000;
const IDLE_STOP = 30000;

/** Owns the loop, input and figure state. Renderers only draw what they are handed. */
export class InkEngine {
  readonly kind: "webgl" | "canvas2d";
  private renderer: InkRenderer;
  private figures = new Map<string, FigureRec>();
  private drops: Drop[] = [];
  private sampler = new PointerSampler();
  private raf = 0;
  private running = false;
  private visible = true;
  private lastFrame = 0;
  private busyUntil = 0;
  private lastInput = performance.now();
  private nextIdle = 0;
  private rng: () => number;
  private stage = { w: 1, h: 1, left: 0, top: 0 };
  private cleanup: Array<() => void> = [];
  private disposed = false;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private o: EngineOptions) {
    const seed = o.seed ?? Math.floor(Math.random() * 1e6);
    this.rng = createRng(seed);
    const tryGL = () => {
      if (o.forceRenderer === "canvas2d") return null;
      try {
        return createGLRenderer(
          o.canvas,
          () => this.stopLoop(),
          () => this.wake(2500),
        );
      } catch {
        return null;
      }
    };
    const gl = tryGL();
    // A canvas that has handed out a WebGL context cannot hand out a 2D one, so the fallback gets a fresh canvas.
    let r: InkRenderer | null = gl;
    if (!r) {
      const fresh = o.canvas.cloneNode(false) as HTMLCanvasElement;
      o.canvas.replaceWith(fresh);
      (this.o as { canvas: HTMLCanvasElement }).canvas = fresh;
      r = createCanvas2DRenderer(fresh);
    }
    if (!r) throw new Error("ink: no renderer available");
    this.renderer = r;
    this.kind = r.kind;
    r.setSeed(seed);
    this.readInk();
    this.measureStage();

    const on = (el: HTMLElement | Window | Document, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => el.removeEventListener(type, fn as EventListener));
    };
    on(o.container, "pointermove", (e: PointerEvent) => this.onPointerMove(e));
    on(o.container, "pointerdown", (e: PointerEvent) => this.onPointerDown(e));
    on(o.container, "pointerleave", (e: PointerEvent) => {
      this.sampler.reset();
      if (e.pointerType === "touch") return;
      for (const f of this.figures.values()) this.setHovered(f, false);
    });
    on(window, "scroll", () => this.wake(600), { passive: true });
    on(window, "resize", () => this.onResize());
    on(document, "visibilitychange", () => (document.hidden ? this.stopLoop() : this.wake(1000)));

    const ro = new ResizeObserver(() => this.onResize());
    ro.observe(o.container);
    this.cleanup.push(() => ro.disconnect());
    const io = new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      if (this.visible) this.wake(1000);
      else this.stopLoop();
    });
    io.observe(o.container);
    this.cleanup.push(() => io.disconnect());
    // Theme change flips the --ink token (light ink on dark ground).
    const mo = new MutationObserver(() => {
      this.readInk();
      this.wake(300);
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    this.cleanup.push(() => mo.disconnect());
  }

  private readInk() {
    const v = getComputedStyle(this.o.container).getPropertyValue("--ink");
    this.renderer.setInk(parseHex(v));
  }

  private measureStage() {
    const r = this.o.container.getBoundingClientRect();
    this.stage = { w: Math.max(1, r.width), h: Math.max(1, r.height), left: r.left, top: r.top };
  }

  /** The stage scrolls with the page, so its origin is re-read whenever it matters. */
  private updateOrigin() {
    const r = this.o.container.getBoundingClientRect();
    this.stage.left = r.left;
    this.stage.top = r.top;
  }

  private onResize() {
    this.measureStage();
    this.renderer.resize(this.stage.w, this.stage.h, window.devicePixelRatio || 1);
    for (const f of this.figures.values()) {
      const b = f.el.getBoundingClientRect();
      this.renderer.resizeFigure(f.geometry.id, b.width, b.height);
      f.restTop = b.top + window.scrollY;
    }
    this.wake(500);
  }

  register(reg: FigureRegistration): () => void {
    const id = reg.geometry.id;
    const b = reg.el.getBoundingClientRect();
    const tracker = new FillTracker();
    tracker.setMask(rasteriseGrid(reg.geometry));
    const rec: FigureRec = {
      ...reg,
      tracker,
      state: "dormant",
      rect: { left: 0, top: 0, width: b.width, height: b.height },
      restTop: b.top + window.scrollY,
      progress: 0,
      bloomStart: performance.now(),
      settleStart: null,
      bleedUntil: 0,
      lastCoverageAt: 0,
      fade: 1,
      fadeTarget: 1,
      scrollMuted: false,
      hovered: false,
    };
    this.figures.set(id, rec);
    if (this.stage.w <= 1) this.measureStage();
    this.renderer.resize(this.stage.w, this.stage.h, window.devicePixelRatio || 1);
    this.renderer.addFigure(
      { id, mask: reg.geometry.mask, viewBox: reg.geometry.viewBox, inkBytes: () => tracker.toBytes() },
      b.width,
      b.height,
    );
    this.wake(BLOOM_MS + 500);
    return () => {
      this.figures.delete(id);
    };
  }

  private pushDrop(f: FigureRec, u: number, v: number, radiusPx: number, strength: number) {
    const radius = radiusPx / Math.max(1, f.rect.width);
    this.drops.push({ figureId: f.geometry.id, u, v, radius, strength });
    f.tracker.stamp(u, v, radius, strength);
    f.bleedUntil = performance.now() + 700;
    f.fadeTarget = 1; // drawing a figure that was drying away brings it back
    if (f.tracker.coverage(0) >= TAKEOVER_AT) this.yieldOthers(f);
    this.wake(1500);
  }

  /** One figure is drawn at a time: once `drawing` has real ink, every other inked figure dries away. */
  private yieldOthers(drawing: FigureRec) {
    for (const g of this.figures.values()) {
      if (g === drawing || g.fadeTarget === 0 || g.state === "dormant") continue;
      this.dry(g);
    }
  }

  /** Start a figure's ink drying away. */
  private dry(f: FigureRec) {
    f.fadeTarget = 0;
    // Leave the solid state at once so the carved detail lines fade with the ink instead of floating over it.
    if (f.state === "complete" || f.state === "revealed") this.emit(f, "filling");
    this.wake(2500);
  }

  /** Track the mouse entering and leaving a figure. Leaving one that carries cursor ink clears it. */
  private setHovered(f: FigureRec, inside: boolean) {
    if (f.hovered === inside) return;
    f.hovered = inside;
    if (!inside && f.fadeTarget !== 0 && (f.state !== "dormant" || f.tracker.coverage(0) > 0)) this.dry(f);
  }

  /** The ink has fully dried: forget it, so the figure is a blank wash again and ready to be drawn. */
  private dried(f: FigureRec) {
    f.tracker.reset();
    this.renderer.clearFigure(f.geometry.id);
    f.settleStart = null;
    f.bleedUntil = 0;
    f.scrollMuted = true;
    f.fade = 1;
    f.fadeTarget = 1;
    this.emit(f, "dormant");
  }

  private local(e: PointerEvent) {
    this.updateOrigin();
    return { x: e.clientX - this.stage.left, y: e.clientY - this.stage.top };
  }

  private onPointerMove(e: PointerEvent) {
    this.lastInput = performance.now();
    const p = this.local(e);
    const s = this.sampler.sample(p.x, p.y, e.timeStamp);
    // Touch has no hover: a finger lifting is not "leaving", and scroll drives the fill there.
    if (e.pointerType !== "touch") {
      for (const f of this.figures.values()) {
        const u = (p.x - f.rect.left) / f.rect.width;
        const v = (p.y - f.rect.top) / f.rect.height;
        this.setHovered(f, u >= -0.04 && u <= 1.04 && v >= -0.04 && v <= 1.04);
      }
    }
    const drop = this.sampler.takeDrop(s.speed);
    if (drop) {
      for (const f of this.figures.values()) {
        if (f.state === "complete" || f.state === "revealed") continue;
        const u = (p.x - f.rect.left) / f.rect.width;
        const v = (p.y - f.rect.top) / f.rect.height;
        if (u < -0.05 || u > 1.05 || v < -0.05 || v > 1.05) continue;
        // Small figures get proportionally smaller drops, so a sweep does not fill one in a single pass.
        const radiusPx = Math.min(drop.radiusPx, f.rect.width * 0.2);
        if (f.tracker.isNearMask(u, v, (radiusPx / f.rect.width) * 0.5)) this.pushDrop(f, u, v, radiusPx, 0.85);
      }
    }
    this.wake(1500);
  }

  private onPointerDown(e: PointerEvent) {
    this.lastInput = performance.now();
    const p = this.local(e);
    for (const f of this.figures.values()) {
      const u = (p.x - f.rect.left) / f.rect.width;
      const v = (p.y - f.rect.top) / f.rect.height;
      if (u >= 0 && u <= 1 && v >= 0 && v <= 1 && f.tracker.isNearMask(u, v, 0.1) && f.state !== "complete") {
        this.pushDrop(f, u, v, 120, 1);
      }
    }
  }

  /** Keep the loop alive for at least `ms` more milliseconds, starting it if needed. */
  wake(ms: number) {
    if (this.disposed) return;
    this.busyUntil = Math.max(this.busyUntil, performance.now() + ms);
    if (!this.running && this.visible && !document.hidden) {
      this.running = true;
      this.lastFrame = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  private stopLoop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private emit(f: FigureRec, state: FigureState) {
    if (f.state === state) return;
    f.state = state;
    this.o.onState?.(f.geometry.id, state);
    if (state === "complete") {
      this.o.container.dispatchEvent(new CustomEvent("ink:complete", { bubbles: true, detail: { id: f.geometry.id } }));
    }
  }

  private frame = (now: number) => {
    if (!this.running || this.disposed) return;
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const vh = window.innerHeight;
    this.updateOrigin();
    let busy = this.drops.length > 0;

    // Idle drops keep the page from looking frozen: every 3-5 s after 4 s without input, for 30 s.
    const idle = now - this.lastInput;
    if (idle > IDLE_AFTER && idle < IDLE_STOP && now >= this.nextIdle) {
      const open = [...this.figures.values()].filter((f) => f.state === "dormant" || f.state === "filling");
      if (open.length) {
        const f = open[Math.floor(this.rng() * open.length)];
        const [u, v] = f.geometry.seeds[Math.floor(this.rng() * f.geometry.seeds.length)];
        this.pushDrop(f, u, v, 50, 0.85);
      }
      this.nextIdle = now + 3000 + this.rng() * 2000;
    }

    const frames: FigureFrame[] = [];
    for (const f of this.figures.values()) {
      const b = f.el.getBoundingClientRect();
      f.rect = { left: b.left - this.stage.left, top: b.top - this.stage.top, width: b.width, height: b.height };
      const target = scrollProgress(b, vh, f.scrollMode, f.restTop);
      const k = 1 - Math.exp(-dt / 0.12);
      f.progress += (target - f.progress) * k;
      if (Math.abs(target - f.progress) < 0.0005) f.progress = target;
      else busy = true;

      const bloom = easeOut((now - f.bloomStart) / BLOOM_MS);
      if (bloom < 1) busy = true;

      if (f.fade !== f.fadeTarget) {
        f.fade = stepFade(f.fade, f.fadeTarget, dt);
        busy = true;
        if (f.fadeTarget === 0 && f.fade <= 0) this.dried(f);
      }

      // While a figure is drying away its state is held, so a still-solid grid cannot flip it back to complete.
      if (now - f.lastCoverageAt > 250 && f.fadeTarget !== 0) {
        f.lastCoverageAt = now;
        const cov = f.tracker.coverage(f.scrollMuted ? 0 : f.progress);
        const next = nextState(f.state, cov);
        if (next === "complete" && f.settleStart === null) f.settleStart = now;
        this.emit(f, next);
      }
      let settle = 0;
      if (f.settleStart !== null) {
        const t = (now - f.settleStart) / SETTLE_MS;
        settle = easeOut(t);
        if (t < 1) busy = true;
        else if (f.state === "complete") this.emit(f, "revealed");
      }
      if (now < f.bleedUntil) busy = true;

      const visibleOnScreen = b.width > 1 && b.bottom > 0 && b.top < vh;
      if (!visibleOnScreen) continue;
      frames.push({
        id: f.geometry.id,
        rect: f.rect,
        scroll: f.scrollMuted ? 0 : scrollFrontHeight(f.progress),
        dormant: DORMANT_LEVEL,
        bloom,
        settle,
        fade: f.fade,
        bleed: now < f.bleedUntil,
        seeds: f.geometry.seeds,
      });
    }

    this.renderer.render(frames, this.drops);
    this.drops = [];
    if (busy) this.busyUntil = Math.max(this.busyUntil, now + 200);

    if (now < this.busyUntil) this.raf = requestAnimationFrame(this.frame);
    else {
      this.running = false;
      // Wake for the next idle drop, if the idle window is still open.
      const untilIdle = this.nextIdle - now;
      if (now - this.lastInput < IDLE_STOP && !this.idleTimer) {
        this.idleTimer = setTimeout(() => {
          this.idleTimer = null;
          this.wake(300);
        }, clamp(untilIdle, 500, 5000));
      }
    }
  };

  dispose() {
    this.disposed = true;
    this.stopLoop();
    if (this.idleTimer) clearTimeout(this.idleTimer);
    for (const c of this.cleanup) c();
    this.renderer.dispose();
  }
}

/** Rasterise the silhouette to the tracker's grid. */
function rasteriseGrid(g: FigureGeometry): Uint8Array {
  const out = new Uint8Array(GRID * GRID);
  const c = document.createElement("canvas");
  c.width = GRID;
  c.height = GRID;
  const ctx = c.getContext("2d");
  if (!ctx) return out.fill(1);
  ctx.scale(GRID / g.viewBox[0], GRID / g.viewBox[1]);
  ctx.fillStyle = "white";
  ctx.fill(new Path2D(g.mask));
  const data = ctx.getImageData(0, 0, GRID, GRID).data;
  for (let i = 0; i < out.length; i++) out[i] = data[i * 4 + 3] > 127 ? 1 : 0;
  return out;
}

export { COMPLETE_AT };
