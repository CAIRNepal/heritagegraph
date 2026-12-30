/** A plain equirectangular frame around an area, for the explore map. */

const WIDTH = 800;
const HEIGHT = 600;
/**
 * The smallest area framed, in degrees (about 1 km, and 200 m once an area is
 * opened), so one point is not magnified without end. The backend clusters for
 * the same frame (``catalog_map.py``): change these together.
 */
const MIN_SPAN = 0.01;
const MIN_SPAN_NARROWED = 0.002;
/** Room left around the area for the markers at its edges. */
const PAD = 1.25;
const KM_PER_DEGREE = 111.32;
const STEPS = [20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002];
const BAR_KM = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05];

export interface MapFrame {
  width: number;
  height: number;
  at: (lng: number, lat: number) => [number, number];
  percent: (lng: number, lat: number) => { left: string; top: string };
  meridians: number[];
  parallels: number[];
  scale: { km: number; width: number };
}

export function mapFrame(
  [west, south, east, north]: [number, number, number, number],
  narrowed = false,
): MapFrame {
  const smallest = narrowed ? MIN_SPAN_NARROWED : MIN_SPAN;
  const midLng = (west + east) / 2;
  const midLat = (south + north) / 2;
  const squeeze = Math.cos((midLat * Math.PI) / 180);
  const across = Math.max(east - west, smallest) * squeeze * PAD;
  const down = Math.max(north - south, smallest) * PAD;
  const perDegree = Math.min(WIDTH / across, HEIGHT / down);

  const at = (lng: number, lat: number): [number, number] => [
    Math.round((WIDTH / 2 + (lng - midLng) * squeeze * perDegree) * 10) / 10,
    Math.round((HEIGHT / 2 - (lat - midLat) * perDegree) * 10) / 10,
  ];
  const percent = (lng: number, lat: number) => {
    const [x, y] = at(lng, lat);
    return { left: `${((x / WIDTH) * 100).toFixed(2)}%`, top: `${((y / HEIGHT) * 100).toFixed(2)}%` };
  };

  const halfLng = WIDTH / 2 / (perDegree * squeeze);
  const halfLat = HEIGHT / 2 / perDegree;
  // Four to ten lines each way, whatever the area.
  const step = STEPS.find((s) => (halfLng * 2) / s >= 4) ?? STEPS[STEPS.length - 1];
  const lines = (mid: number, half: number) => {
    const out: number[] = [];
    for (let v = Math.ceil((mid - half) / step) * step; v <= mid + half; v += step) out.push(v);
    return out;
  };

  const kmPerUnit = KM_PER_DEGREE / perDegree;
  const km = BAR_KM.find((k) => k / kmPerUnit <= WIDTH / 4) ?? BAR_KM[BAR_KM.length - 1];

  return {
    width: WIDTH,
    height: HEIGHT,
    at,
    percent,
    meridians: lines(midLng, halfLng).map((lng) => at(lng, midLat)[0]),
    parallels: lines(midLat, halfLat).map((lat) => at(midLng, lat)[1]),
    scale: { km, width: km / kmPerUnit },
  };
}
