import { MAP_PLACES } from "@/lib/map-places";
import type { MapFrame } from "@/lib/map-frame";

/** Half a marker (44 px), a line of small text, and a generous letter, in screen pixels. */
const MARKER_RADIUS = 22;
const LINE = 16;
const LETTER = 7;
/** Distances tried above and below a dot that a marker covers. */
const LIFTS = [32, 42, 52];

export interface PlaceLabel {
  key: (typeof MAP_PLACES)[number]["key"];
  x: number;
  y: number;
  /** Where the name is written: beside its dot, or clear of a marker that covers it. */
  side: "left" | "right" | "above" | "below";
  /** For a name above or below: how far its middle is from the dot, in screen pixels. */
  lift: number;
}

type Box = [left: number, top: number, right: number, bottom: number];

const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * The towns that fit in the frame without covering a marker or each other, for a
 * map drawn with ``unitsPerPx`` frame units to the screen pixel. A town is often
 * where the records are, so its name moves off the marker rather than vanishing.
 */
export function placeLabels(frame: MapFrame, markers: [number, number][], unitsPerPx: number): PlaceLabel[] {
  const radius = MARKER_RADIUS * unitsPerPx;
  const half = (LINE / 2) * unitsPerPx;
  const taken: Box[] = markers.map(([x, y]) => [x - radius, y - radius, x + radius, y + radius]);
  // The scale bar's corner.
  taken.push([0, frame.height - 2 * LINE * unitsPerPx, frame.width / 3, frame.height]);
  const out: PlaceLabel[] = [];
  for (const place of MAP_PLACES) {
    const [x, y] = frame.at(place.lng, place.lat);
    if (x < 0 || x > frame.width || y < half || y > frame.height - half) continue;
    const width = (place.key.length * LETTER + 10) * unitsPerPx;
    const beside = (side: "left" | "right"): Box =>
      side === "right" ? [x - 4, y - half, x + width, y + half] : [x - width, y - half, x + 4, y + half];
    const off = (lift: number): Box => {
      const middle = y + lift * unitsPerPx;
      return [x - width / 2, middle - half, x + width / 2, middle + half];
    };
    // A dot in plain sight keeps its name beside it; only a covered one is named
    // above or below, where the marker shows what the name belongs to.
    const covered = markers.some(([mx, my]) => Math.hypot(x - mx, y - my) < radius);
    const choices = [
      { side: "right" as const, lift: 0, box: beside("right") },
      { side: "left" as const, lift: 0, box: beside("left") },
      ...(covered ? LIFTS : []).flatMap((lift) => [
        { side: "below" as const, lift, box: off(lift) },
        { side: "above" as const, lift: -lift, box: off(-lift) },
      ]),
    ];
    const free = choices.find(
      ({ box }) => box[0] >= 0 && box[2] <= frame.width && box[1] >= 0 && box[3] <= frame.height && !taken.some((t) => overlaps(box, t)),
    );
    if (!free) continue;
    taken.push(free.box);
    out.push({ key: place.key, x, y, side: free.side, lift: free.lift });
  }
  return out;
}
