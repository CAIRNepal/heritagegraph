"use client";

import { useEffect, useRef } from "react";

/**
 * The drifting thread field. Its own 2D canvas under the ink canvas (the page keeps one WebGL context);
 * loaded after first paint. With reduced motion it draws one still frame.
 */
export function InkGraph() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvas.current;
    const container = cv?.parentElement;
    if (!cv || !container) return;
    let cancelled = false;
    let field: { dispose(): void } | null = null;
    const seedParam = new URLSearchParams(window.location.search).get("inkSeed");
    const start = async () => {
      const { GraphField } = await import("./graph-field");
      if (cancelled) return;
      try {
        field = new GraphField({
          canvas: cv,
          container,
          seed: seedParam ? Number(seedParam) : Math.floor(Math.random() * 1e6),
          reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        });
      } catch {
        // No 2D context: the hero simply has no threads.
      }
    };
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 120));
    idle(() => void start());
    return () => {
      cancelled = true;
      field?.dispose();
    };
  }, []);

  return <canvas ref={canvas} aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 h-full w-full" />;
}
