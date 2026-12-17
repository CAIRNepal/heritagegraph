"use client";

import { useEffect, useRef, useState } from "react";

import { FIGURES } from "./figures";
import type { FigureState } from "./fill-tracker";
import { useInk } from "./InkStage";

interface InkFigureProps {
  id: keyof typeof FIGURES;
  /** Describes the object and its cultural context, for screen readers. */
  alt: string;
  /** `pass` fills as the visitor scrolls past (figures in view at load); `enter` fills as it scrolls into view. */
  scrollMode?: "enter" | "pass";
  className?: string;
}

/**
 * An ink silhouette. The SVG is the accessible, crisp layer and the whole fallback: it shows a faint
 * wash by default and a solid fill with reduced motion. The engine's canvas draws the live ink behind it.
 * Decorative: the figure carries no link, so the effect never gates anything.
 */
export function InkFigure({ id, alt, scrollMode = "pass", className = "" }: InkFigureProps) {
  const geometry = FIGURES[id];
  const ink = useInk();
  const el = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<FigureState>("dormant");
  const register = ink?.register;

  useEffect(() => {
    if (!register || !el.current) return;
    return register({ geometry, el: el.current, scrollMode }, setState);
  }, [register, geometry, scrollMode]);

  return (
    <figure data-state={state} className={`ink-figure ${className}`}>
      <div ref={el} className="relative w-full" style={{ aspectRatio: `${geometry.viewBox[0]} / ${geometry.viewBox[1]}` }}>
        <svg
          viewBox={`0 0 ${geometry.viewBox[0]} ${geometry.viewBox[1]}`}
          role="img"
          aria-label={alt}
          className="absolute inset-0 h-full w-full overflow-visible"
        >
          <path d={geometry.mask} className="ink-fill" />
          <path d={geometry.mask} className="ink-outline" fill="none" vectorEffect="non-scaling-stroke" />
          {geometry.detail && <path d={geometry.detail} className="ink-detail" fill="none" vectorEffect="non-scaling-stroke" />}
        </svg>
      </div>
    </figure>
  );
}
