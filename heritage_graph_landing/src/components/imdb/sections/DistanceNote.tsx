"use client";

import { distanceMessage } from "@/lib/record-insights";
import { useT } from "@/lib/use-t";

/** "About 185 km south-west of Kathmandu", in the interface language; nothing outside the Nepal frame. */
export function DistanceNote({ at }: { at: { lat: number; lng: number } | undefined }) {
  const t = useT();
  const message = distanceMessage(at);
  if (!message) return null;
  return <p className="mt-1 text-muted-foreground">{t(message.key, message.values)}</p>;
}
