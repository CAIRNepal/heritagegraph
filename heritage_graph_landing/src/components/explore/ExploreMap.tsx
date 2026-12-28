import Link from "next/link";
import { HgIcon } from "@/components/hg-icon";
import { N } from "@/components/N";
import { T } from "@/components/T";
import type { ApiMap, ApiMapCluster } from "@/lib/catalog-api";
import { CATEGORY_ICON } from "@/lib/category-icons";
import { isHeritageCategory } from "@/lib/heritage-record";
import { mapFrame } from "@/lib/map-frame";
import { NEPAL_OUTLINE } from "@/lib/nepal-outline";
import { KATHMANDU } from "@/lib/record-insights";

interface ExploreMapProps {
  map: ApiMap;
  /** The same results as a list: the map's equivalent for any reader. */
  listHref: string;
  /** This map looking at one area, or at everything for none. */
  areaHref: (bbox?: string) => string;
  /** Whether the map is looking at one area. */
  narrowed: boolean;
}

const MARKER =
  "absolute flex size-7 sm:size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-xs font-medium tabular-nums focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground hover:z-10";

/**
 * The current results on a plain drawn map: no tiles, no script and no
 * third-party request. Every marker is a link, so it works from the keyboard;
 * records close together share a marker that opens the area around them.
 */
export function ExploreMap({ map, listHref, areaHref, narrowed }: ExploreMapProps) {
  const frame = map.bbox ? mapFrame(map.bbox) : undefined;
  const stacks = map.clusters.filter((c) => c.records && c.count > 1);
  const kathmandu = frame?.at(KATHMANDU.lng, KATHMANDU.lat);
  // The name is left out where a marker would sit on it.
  const covered =
    kathmandu &&
    map.clusters.some((c) => {
      const [x, y] = frame!.at(c.lng, c.lat);
      return Math.abs(y - kathmandu[1]) < 30 && x > kathmandu[0] - 30 && x < kathmandu[0] + 130;
    });

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b py-2 text-sm text-muted-foreground">
        <p aria-live="polite" className="flex items-center gap-2">
          <HgIcon name="map" size={18} />
          <span>
            <T k="explore.map.mapped" values={{ count: map.mapped }} />
            {map.not_mapped > 0 && (
              <>
                {" · "}
                <T k="explore.map.unmapped" values={{ count: map.not_mapped }} />
              </>
            )}
          </span>
        </p>
        <Link href={listHref} className="ml-auto py-1 underline underline-offset-4">
          <T k="explore.map.asList" />
        </Link>
      </div>

      {!frame || map.clusters.length === 0 ? (
        <p className="mt-4 border bg-surface-low p-8 text-center">
          <T k="explore.map.none" />
        </p>
      ) : (
        <div className="relative mt-4 aspect-[4/3] w-full overflow-hidden border bg-surface-low">
          <svg viewBox={`0 0 ${frame.width} ${frame.height}`} aria-hidden className="absolute inset-0 size-full">
            <polygon
              points={NEPAL_OUTLINE.map(([lng, lat]) => frame.at(lng, lat).join(",")).join(" ")}
              className="fill-surface-high stroke-outline"
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
            {frame.meridians.map((x) => (
              <line key={`x${x}`} x1={x} x2={x} y1={0} y2={frame.height} className="stroke-outline/30" />
            ))}
            {frame.parallels.map((y) => (
              <line key={`y${y}`} y1={y} y2={y} x1={0} x2={frame.width} className="stroke-outline/30" />
            ))}
            {kathmandu && (
              <g className="fill-muted-foreground">
                <rect x={kathmandu[0] - 4} y={kathmandu[1] - 4} width={8} height={8} />
                {!covered && (
                  <text x={kathmandu[0] + 10} y={kathmandu[1] + 6} className="text-[18px]">
                    <T k="explore.map.kathmandu" />
                  </text>
                )}
              </g>
            )}
            <g className="fill-foreground stroke-foreground">
              <line x1={16} x2={16 + frame.scale.width} y1={frame.height - 16} y2={frame.height - 16} strokeWidth={3} />
              <text x={16} y={frame.height - 24} stroke="none" className="text-[18px]">
                <T k="explore.map.scale" values={{ km: frame.scale.km }} />
              </text>
            </g>
          </svg>
          <ul className="contents">
            {map.clusters.map((c) => (
              <Marker key={`${c.lat},${c.lng}`} cluster={c} position={frame.percent(c.lng, c.lat)} areaHref={areaHref} />
            ))}
          </ul>
        </div>
      )}

      {narrowed && (
        <Link href={areaHref()} className="label-caps mt-3 inline-flex h-11 items-center border px-5 hover:border-foreground">
          <T k="explore.map.zoomOut" />
        </Link>
      )}

      {stacks.map((c) => (
        <section key={stackId(c)} id={stackId(c)} className="mt-4 scroll-mt-20 border target:border-foreground">
          <h2 className="border-b px-3 py-2 font-sans text-sm font-medium">
            <T k="explore.map.stacked" values={{ count: c.count }} />
          </h2>
          <ul className="divide-y">
            {c.records!.map((r) => (
              <li key={r.id}>
                <Link href={`/heritage/${r.id}`} className="flex min-h-11 items-center gap-2 px-3 text-sm hover:bg-surface-high">
                  <HgIcon name={isHeritageCategory(r.category) ? CATEGORY_ICON[r.category] : "heritage-site"} size={16} />
                  {r.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function stackId(c: ApiMapCluster): string {
  return `spot-${c.records?.[0]?.id}`;
}

interface MarkerProps {
  cluster: ApiMapCluster;
  position: { left: string; top: string };
  areaHref: (bbox: string) => string;
}

function Marker({ cluster, position, areaHref }: MarkerProps) {
  const one = cluster.count === 1 ? cluster.records?.[0] : undefined;
  if (one) {
    return (
      <li>
        <Link href={`/heritage/${one.id}`} title={one.name} style={position} className={`${MARKER} border-2 border-primary bg-background text-primary`}>
          <HgIcon name={isHeritageCategory(one.category) ? CATEGORY_ICON[one.category] : "heritage-site"} size={18} />
          <span className="sr-only">
            <T k="explore.map.open" values={{ name: one.name }} />
          </span>
        </Link>
      </li>
    );
  }
  const zoom = Boolean(cluster.bbox);
  return (
    <li>
      <Link
        href={zoom ? areaHref(cluster.bbox!) : `#${stackId(cluster)}`}
        style={position}
        className={`${MARKER} bg-primary-fill text-primary-fill-foreground`}
      >
        <span aria-hidden>
          <N value={cluster.count} />
        </span>
        <span className="sr-only">
          <T k={zoom ? "explore.map.zoom" : "explore.map.stack"} values={{ count: cluster.count }} />
        </span>
      </Link>
    </li>
  );
}
