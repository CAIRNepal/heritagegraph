import { MAP_PLACES } from "@/lib/map-places";
import type { MapFrame } from "@/lib/map-frame";

/** Half a marker (44 px), a line of small text, and a generous letter, in screen pixels. */
const MARKER_RADIUS = 22;
const LINE = 16;
const LETTER = 7;

export interface PlaceLabel {
  key: (typeof MAP_PLACES)[number]["key"];
  x: number;
  y: number;
  /** Which side of its dot the name is written on. */
  side: "left" | "right";
}

type Box = [left: number, top: number, right: number, bottom: number];

const overlaps = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * The towns that fit in the frame without covering a marker or each other, for a
 * map drawn with ``unitsPerPx`` frame units to the screen pixel.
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
    for (const side of ["right", "left"] as const) {
      const box: Box = side === "right" ? [x - 4, y - half, x + width, y + half] : [x - width, y - half, x + 4, y + half];
      if (box[0] < 0 || box[2] > frame.width || taken.some((t) => overlaps(box, t))) continue;
      taken.push(box);
      out.push({ key: place.key, x, y, side });
      break;
    }
  }
  return out;
}
