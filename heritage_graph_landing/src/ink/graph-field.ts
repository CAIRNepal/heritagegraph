import { generateGraph, quietFactor, repelTarget, wrapDelta, wrapX, type Graph } from "./graph";
import { clamp, easeOut } from "./math";

interface FieldOptions {
  canvas: HTMLCanvasElement;
  container: HTMLElement;
  seed: number;
  reduced: boolean;
}

type Rect = { left: number; top: number; right: number; bottom: number };

const DRIFT = 10; // px per second, left to right
const HELD = 3; // drift while the pointer is in the hero
const GLOW_R = 150;
const PUSH_TAU = 0.14; // seconds: how quickly a node gets out of the pointer's way
const RETURN_TAU = 0.9; // and how slowly it drifts back once the pointer has gone

const smooth = (t: number) => t * t * (3 - 2 * t);
/** Threads stay faintly present behind the hero copy (hairlines at this alpha do not touch its contrast). */
const QUIET_FLOOR = 0.2;

/**
 * Gold threads between ink nodes, drifting slowly left to right behind the figures. Purely decorative:
 * nodes run away from the pointer (and glide back when it leaves), the threads stretch to follow them and
 * brighten around it, and the drift slows. It holds no content and takes no focus.
 */
export class GraphField {
  private ctx: CanvasRenderingContext2D;
  private graph!: Graph;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private quiet: Rect[] = [];
  private gold = "";
  private ink = "";
  private offset = 0;
  private speed = DRIFT;
  private start = performance.now();
  private last = performance.now();
  /** Pointer in viewport coordinates; converted to stage px each frame, so scrolling keeps it right. */
  private pointer: { x: number; y: number } | null = null;
  /** Per-node displacement from its resting spot, x then y, in px. */
  private disp = new Float32Array(0);
  private raf = 0;
  private running = false;
  private visible = true;
  private cleanup: Array<() => void> = [];

  constructor(private o: FieldOptions) {
    const ctx = o.canvas.getContext("2d");
    if (!ctx) throw new Error("ink graph: no 2d context");
    this.ctx = ctx;
    this.readColours();
    this.measure();

    const on = (el: EventTarget, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => el.removeEventListener(type, fn as EventListener));
    };
    on(o.container, "pointermove", (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      this.pointer = { x: e.clientX, y: e.clientY };
    });
    on(o.container, "pointerleave", () => (this.pointer = null));
    on(document, "visibilitychange", () => (document.hidden ? this.stop() : this.play()));

    const ro = new ResizeObserver(() => {
      this.measure();
      if (o.reduced) this.draw(performance.now(), 0, 0);
    });
    ro.observe(o.container);
    this.cleanup.push(() => ro.disconnect());
    const io = new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      if (this.visible) this.play();
      else this.stop();
    });
    io.observe(o.container);
    this.cleanup.push(() => io.disconnect());
    const mo = new MutationObserver(() => {
      this.readColours();
      if (o.reduced) this.draw(performance.now(), 0, 0);
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    this.cleanup.push(() => mo.disconnect());

    if (o.reduced) this.draw(performance.now(), 0, 0);
    else this.play();
  }

  private readColours() {
    const cs = getComputedStyle(this.o.container);
    this.gold = cs.getPropertyValue("--brand-gold").trim();
    this.ink = cs.getPropertyValue("--ink").trim();
  }

  private measure() {
    const r = this.o.container.getBoundingClientRect();
    const w = Math.max(1, r.width);
    const h = Math.max(1, r.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.o.canvas.width = Math.round(w * this.dpr);
    this.o.canvas.height = Math.round(h * this.dpr);
    if (!this.graph || Math.abs(w - this.w) > 1 || Math.abs(h - this.h) > 1) {
      this.w = w;
      this.h = h;
      this.graph = generateGraph(this.o.seed, w, h);
      this.disp = new Float32Array(this.graph.nodes.length * 2);
    }
    // Threads fade out behind the copy, so text contrast never depends on them.
    this.quiet = [...this.o.container.querySelectorAll("[data-ink-quiet]")].map((el) => {
      const q = el.getBoundingClientRect();
      return { left: q.left - r.left - 16, top: q.top - r.top - 12, right: q.right - r.left + 16, bottom: q.bottom - r.top + 12 };
    });
  }

  private play() {
    if (this.running || this.o.reduced || !this.visible || document.hidden) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  private frame = (now: number) => {
    if (!this.running) return;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const target = this.pointer ? HELD : DRIFT;
    this.speed += (target - this.speed) * (1 - Math.exp(-dt / 0.6));
    this.offset += this.speed * dt;
    this.draw(now, (now - this.start) / 1000, dt);
    this.raf = requestAnimationFrame(this.frame);
  };

  /** `elapsed` drives the entrance and the bob; reduced motion draws the settled web with no bob and no flight. */
  private draw(_now: number, elapsed: number, dt: number) {
    const { ctx, graph, w, h } = this;
    const reduced = this.o.reduced;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!this.gold || !this.ink) return;

    let p: { x: number; y: number } | null = null;
    if (this.pointer && !reduced) {
      const r = this.o.container.getBoundingClientRect();
      p = { x: this.pointer.x - r.left, y: this.pointer.y - r.top };
    }

    // Nodes run from the pointer: each eases toward the spot that keeps it clear, then back once it is free.
    const pts = graph.nodes.map((n, i) => {
      const bx = wrapX(n.x, this.offset, graph.tile);
      const by = n.y + (reduced ? 0 : Math.sin(elapsed * 0.6 + n.phase) * n.amp);
      const [tx, ty] = p ? repelTarget(bx, by, p.x, p.y, n.phase) : [0, 0];
      const dx = this.disp[i * 2];
      const dy = this.disp[i * 2 + 1];
      const tau = Math.hypot(tx, ty) > Math.hypot(dx, dy) ? PUSH_TAU : RETURN_TAU;
      const k = 1 - Math.exp(-dt / tau);
      this.disp[i * 2] = dx + (tx - dx) * k;
      this.disp[i * 2 + 1] = dy + (ty - dy) * k;
      return { x: bx + this.disp[i * 2], y: by + this.disp[i * 2 + 1] };
    });
    const fade = (x: number, y: number) =>
      Math.max(QUIET_FLOOR, quietFactor(x, y, this.quiet)) * smooth(clamp(y / 40)) * smooth(clamp((h - y) / 70)) * smooth(clamp((x + 40) / 120)) * smooth(clamp((w + 40 - x) / 120));

    // Threads. They follow the fleeing nodes, so they stretch and thin out around the pointer.
    ctx.lineCap = "round";
    ctx.strokeStyle = this.gold;
    ctx.lineWidth = 0.8;
    graph.edges.forEach(([a, b], i) => {
      const enter = reduced ? 1 : easeOut((elapsed - 0.8 - graph.delay[i] * 0.9) / 0.9);
      if (enter <= 0) return;
      const pa = pts[a];
      const qx = pa.x + wrapDelta(pts[b].x - pa.x, graph.tile);
      const qy = pts[b].y;
      const ex = pa.x + (qx - pa.x) * enter;
      const ey = pa.y + (qy - pa.y) * enter;
      let base = 0.26;
      if (p) base += 0.3 * clamp(1 - Math.hypot((pa.x + ex) / 2 - p.x, (pa.y + ey) / 2 - p.y) / GLOW_R);
      const SEG = 3;
      for (let s = 0; s < SEG; s++) {
        const x0 = pa.x + ((ex - pa.x) * s) / SEG;
        const y0 = pa.y + ((ey - pa.y) * s) / SEG;
        const x1 = pa.x + ((ex - pa.x) * (s + 1)) / SEG;
        const y1 = pa.y + ((ey - pa.y) * (s + 1)) / SEG;
        const f = fade((x0 + x1) / 2, (y0 + y1) / 2);
        if (f <= 0.01) continue;
        ctx.globalAlpha = base * f;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
      }
    });

    // Nodes: ink dots, a little larger and darker near the pointer; hubs carry a soft gold halo.
    graph.nodes.forEach((n, i) => {
      const pt = pts[i];
      const enter = reduced ? 1 : easeOut((elapsed - 0.5 - (n.x / graph.tile) * 0.6) / 0.6);
      const f = fade(pt.x, pt.y) * enter;
      if (f <= 0.01) return;
      const prox = p ? clamp(1 - Math.hypot(pt.x - p.x, pt.y - p.y) / GLOW_R) : 0;
      const r = n.r * (1 + 0.6 * prox);
      if (n.hub) {
        ctx.fillStyle = this.gold;
        ctx.globalAlpha = (0.14 + 0.12 * prox) * f;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r * 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = this.ink;
      ctx.globalAlpha = ((n.hub ? 0.75 : 0.55) + 0.3 * prox) * f;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  dispose() {
    this.stop();
    for (const c of this.cleanup) c();
  }
}
