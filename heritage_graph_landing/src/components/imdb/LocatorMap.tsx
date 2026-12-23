"use client";

import { KATHMANDU, projector } from "@/lib/record-insights";
import { useT } from "@/lib/use-t";
import { cn } from "@/lib/utils";

interface LocatorMapProps {
  lat: number;
  lng: number;
  /** The record's place, printed beside its marker. */
  label: string;
  className?: string;
}

const W = 640;

/**
 * Where in Nepal a record is: the country's outline, Kathmandu for scale, and
 * the record's point. Drawn on the server from a public-domain boundary, so it
 * needs no map tiles, no script and no third-party request.
 */
export function LocatorMap({ lat, lng, label, className }: LocatorMapProps) {
  const t = useT("record.locator");
  const { height, project, outline } = projector(W);
  const [x, y] = project(lng, lat);
  const [kx, ky] = project(KATHMANDU.lng, KATHMANDU.lat);
  // Labels flip to the left of their marker when they would run off the right edge.
  const flip = x > W * 0.72;
  const sameSpot = Math.hypot(x - kx, y - ky) < 40;

  return (
    <svg
      viewBox={`-8 -40 ${W + 16} ${height + 56}`}
      role="img"
      aria-label={t("label", { label })}
      className={cn("block h-auto w-full", className)}
    >
      <polygon points={outline} className="fill-surface-high stroke-outline" strokeWidth={1.25} strokeLinejoin="round" />

      {!sameSpot && (
        <g className="fill-muted-foreground">
          <circle cx={kx} cy={ky} r={6} />
          <text x={kx + 12} y={ky + 7} className="text-[22px]">
            Kathmandu
          </text>
        </g>
      )}

      <g>
        <circle cx={x} cy={y} r={26} className="fill-brand-gold/25 motion-safe:animate-pulse" />
        <circle cx={x} cy={y} r={10} className="fill-brand-gold stroke-background" strokeWidth={3} />
        <text
          x={flip ? x - 18 : x + 18}
          y={y - 18}
          textAnchor={flip ? "end" : "start"}
          className="fill-foreground font-serif text-[30px]"
        >
          {label}
        </text>
      </g>
    </svg>
  );
}
