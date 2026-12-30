"use client";

import { distanceMessage } from "@/lib/record-insights";
import { useT } from "@/lib/use-t";

/** "About 185 km south-west of Kathmandu", in the interface language; nothing outside the Nepal frame. */
export function DistanceNote({ at, name }: { at: { lat: number; lng: number } | undefined; name?: string }) {
  const t = useT();
  const message = distanceMessage(at, name);
  if (!message) return null;
  return <p className="mt-1 text-muted-foreground">{t(message.key, message.values)}</p>;
}
