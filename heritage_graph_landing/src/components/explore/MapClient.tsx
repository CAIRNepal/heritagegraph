"use client";

import { useEffect, useRef } from "react";
import { MAP_PLACES } from "@/lib/map-places";
import { compassPoint, distanceKm } from "@/lib/record-insights";
import { useT } from "@/lib/use-t";

/**
 * What the map needs from the browser. Opening an area replaces the marker that
 * held the focus, so the focus goes to the results; and while the map is on
 * screen the page is marked, which keeps the chat button off the markers on a
 * phone.
 */
export function MapEffects({ area }: { area?: string }) {
  const mark = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (window.location.hash === "#results") document.getElementById("results")?.focus({ preventScroll: true });
  }, [area]);

  useEffect(() => {
    const map = mark.current?.closest("[data-explore-map]")?.querySelector("[data-map-frame]");
    if (!map || typeof IntersectionObserver === "undefined") return;
    const root = document.documentElement;
    const seen = new IntersectionObserver(([entry]) => {
      root.toggleAttribute("data-map-in-view", entry.isIntersecting);
    });
    seen.observe(map);
    return () => {
      seen.disconnect();
      root.removeAttribute("data-map-in-view");
    };
  }, [area]);

  return <span ref={mark} hidden />;
}

/** Where the middle of a zoomed map is, from the nearest town the map knows. */
export function NearestTown({ lat, lng }: { lat: number; lng: number }) {
  const t = useT("explore");
  const centre = { lat, lng };
  const [town, km] = MAP_PLACES.map((p) => [p, distanceKm(p, centre)] as const).reduce((a, b) => (b[1] < a[1] ? b : a));
  const name = t(`map.places.${town.key}`);
  return (
    <p className="border-b py-2 text-sm text-muted-foreground">
      {km < 2
        ? t("map.at", { town: name })
        : t("map.near", { town: name, km: Math.round(km), point: compassPoint(town, centre).replace("-", "_") })}
    </p>
  );
}
