"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { FigureState } from "./fill-tracker";
import type { InkEngine, FigureRegistration } from "./engine";
import { InkGraph } from "./InkGraph";
import { InkMist } from "./InkMist";

export type InkMode = "pending" | "static" | "webgl" | "canvas2d";

interface InkApi {
  register: (reg: FigureRegistration, onState: (s: FigureState) => void) => () => void;
  mode: InkMode;
}

const InkContext = createContext<InkApi | null>(null);
export const useInk = () => useContext(InkContext);

interface InkStageProps {
  children: ReactNode;
  className?: string;
  /** Misty ridgelines behind the figures. */
  mist?: boolean;
  /** Drifting gold threads between ink nodes, behind the figures. */
  graph?: boolean;
}

/**
 * One stage per page section: a single canvas (so a single WebGL context) behind the figures and
 * content. The engine is loaded after first paint and never blocks it; until then, and with reduced
 * motion, the figures show as plain SVG.
 */
export function InkStage({ children, className = "", mist = true, graph = false }: InkStageProps) {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<InkEngine | null>(null);
  const pending = useRef<Array<{ reg: FigureRegistration; onState: (s: FigureState) => void; off?: () => void }>>([]);
  const callbacks = useRef(new Map<string, (s: FigureState) => void>());
  const [mode, setMode] = useState<InkMode>("pending");

  useEffect(() => {
    const el = container.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduced.matches) {
      setMode("static");
      return;
    }
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const start = async () => {
      try {
        const { InkEngine } = await import("./engine");
        if (cancelled) return;
        const seed = params.get("inkSeed");
        const force = params.get("inkRenderer");
        const eng = new InkEngine({
          container: el,
          canvas: cv,
          seed: seed ? Number(seed) : undefined,
          forceRenderer: force === "canvas2d" ? "canvas2d" : undefined,
          onState: (id, s) => callbacks.current.get(id)?.(s),
        });
        engine.current = eng;
        for (const p of pending.current) p.off = eng.register(p.reg);
        setMode(eng.kind);
      } catch {
        // No renderer: the static SVG figures stay, filled.
        if (!cancelled) setMode("static");
      }
    };
    // After the first paint, so the hero's Largest Contentful Paint is never delayed.
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 120));
    const handle = idle(() => void start());
    return () => {
      cancelled = true;
      if (window.cancelIdleCallback && typeof handle === "number") window.cancelIdleCallback(handle);
      engine.current?.dispose();
      engine.current = null;
    };
  }, []);

  const register = useCallback<InkApi["register"]>((reg, onState) => {
    const id = reg.geometry.id;
    callbacks.current.set(id, onState);
    const entry: { reg: FigureRegistration; onState: (s: FigureState) => void; off?: () => void } = { reg, onState };
    pending.current.push(entry);
    if (engine.current) entry.off = engine.current.register(reg);
    return () => {
      entry.off?.();
      pending.current = pending.current.filter((p) => p !== entry);
      callbacks.current.delete(id);
    };
  }, []);

  const api = useMemo<InkApi>(
    () => ({ register, mode }),
    [register, mode],
  );

  return (
    <InkContext.Provider value={api}>
      <div ref={container} data-ink-mode={mode} className={`relative z-10 ${className}`}>
        {mist && <InkMist />}
        {graph && <InkGraph />}
        <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 h-full w-full" />
        <div className="relative z-10">{children}</div>
      </div>
    </InkContext.Provider>
  );
}
