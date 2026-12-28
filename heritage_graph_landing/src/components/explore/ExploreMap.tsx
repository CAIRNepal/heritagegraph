import Link from "next/link";
import { Labelled } from "@/app/explore/explore-labels";
import { MapEffects, NearestTown } from "@/components/explore/MapClient";
import { HgIcon } from "@/components/hg-icon";
import { N } from "@/components/N";
import { T } from "@/components/T";
import type { ApiMap, ApiMapCluster } from "@/lib/catalog-api";
import { CATEGORY_ICON } from "@/lib/category-icons";
import { isHeritageCategory } from "@/lib/heritage-record";
import { countryName } from "@/lib/countries";
import { mapFrame, type MapFrame } from "@/lib/map-frame";
import { placeLabels, type PlaceLabel } from "@/lib/map-labels";
import { NEPAL_OUTLINE } from "@/lib/nepal-outline";
import { TURKEY_OUTLINE } from "@/lib/turkey-outline";
import { cn } from "@/lib/utils";

interface ExploreMapProps {
  map: ApiMap;
  /** The same results as a list: the map's equivalent for any reader. */
  listHref: string;
  /** This map looking at one area, or at everything for none. */
  areaHref: (bbox?: string) => string;
  /** Whether the reader chose the area shown. */
  narrowed: boolean;
  /** The area asked for, ``west,south,east,north``; none for everything. */
  area?: string;
}

/** Frame units to the screen pixel: the narrowest phone, and a wider screen. */
const PHONE = 800 / 320;
const DESKTOP = 800 / 720;

const MARKER =
  "absolute flex size-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-xs font-medium tabular-nums focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground hover:z-10";

/**
 * The current results on a plain drawn map: no tiles, no script and no
 * third-party request. Every marker is a link, so it works from the keyboard;
 * records close together share a marker that opens the area around them.
 */
export function ExploreMap({ map, listHref, areaHref, narrowed, area }: ExploreMapProps) {
  const frame = map.bbox ? mapFrame(map.bbox, Boolean(area)) : undefined;
  const stacks = map.clusters.filter((c) => c.records && c.count > 1);
  const inView = map.clusters.reduce((n, c) => n + c.count, 0);
  const countries = map.countries ?? [];

  return (
    <div data-explore-map>
      <MapEffects area={area} />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b py-2 text-sm text-muted-foreground">
        <p aria-live="polite" className="flex items-center gap-2">
          <HgIcon name="map" size={18} />
          <span>
            {area ? (
              <T k="explore.map.inView" values={{ shown: inView, count: map.mapped }} />
            ) : (
              <T k="explore.map.mapped" values={{ count: map.mapped }} />
            )}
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

      {countries.length > 1 && (
        <Labelled as="nav" labelKey="explore.map.area" className="mt-3 flex w-fit max-w-full flex-wrap border">
          {[...countries, { code: "", mapped: map.mapped, bbox: map.extent ?? "" }].map((c) => (
            <Link
              key={c.code || "all"}
              href={`${areaHref(c.bbox)}#results`}
              aria-current={c.bbox === area ? "true" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-2 px-4 text-sm",
                c.bbox === area ? "bg-primary-fill text-primary-fill-foreground" : "hover:bg-surface-high",
              )}
            >
              {c.code ? countryName(c.code) : <T k="explore.map.allCountries" />}
              <span className="tabular-nums">
                <N value={c.mapped} />
              </span>
            </Link>
          ))}
        </Labelled>
      )}

      {narrowed && map.bbox && <NearestTown lng={(map.bbox[0] + map.bbox[2]) / 2} lat={(map.bbox[1] + map.bbox[3]) / 2} />}

      {!frame || (map.clusters.length === 0 && !narrowed) ? (
        <p className="mt-4 border bg-surface-low p-8 text-center">
          <T k="explore.map.none" />
        </p>
      ) : (
        <div data-map-frame className="relative mt-4 aspect-[4/3] w-full overflow-hidden border bg-surface-low">
          <svg viewBox={`0 0 ${frame.width} ${frame.height}`} aria-hidden className="absolute inset-0 size-full">
            {[NEPAL_OUTLINE, ...TURKEY_OUTLINE].map((ring, i) => (
              <polygon
                key={i}
                points={ring.map(([lng, lat]) => frame.at(lng, lat).join(",")).join(" ")}
                className="fill-surface-high stroke-outline"
                strokeWidth={1.5}
                strokeLinejoin="round"
              />
            ))}
            {frame.meridians.map((x) => (
              <line key={`x${x}`} x1={x} x2={x} y1={0} y2={frame.height} className="stroke-outline/30" />
            ))}
            {frame.parallels.map((y) => (
              <line key={`y${y}`} y1={y} y2={y} x1={0} x2={frame.width} className="stroke-outline/30" />
            ))}
            <g className="fill-foreground stroke-foreground">
              <line x1={16} x2={16 + frame.scale.width} y1={frame.height - 16} y2={frame.height - 16} strokeWidth={3} />
              <text x={16} y={frame.height - 24} stroke="none" className="text-[18px]">
                <T k="explore.map.scale" values={{ km: frame.scale.km }} />
              </text>
            </g>
          </svg>
          <PlaceNames frame={frame} clusters={map.clusters} />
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

/** Town names for reference, placed clear of the markers at each screen size. */
function PlaceNames({ frame, clusters }: { frame: MapFrame; clusters: ApiMapCluster[] }) {
  const markers = clusters.map((c) => frame.at(c.lng, c.lat));
  const phone = placeLabels(frame, markers, PHONE);
  const desktop = placeLabels(frame, markers, DESKTOP);
  const id = (p: PlaceLabel) => `${p.key}-${p.side}-${p.lift}`;
  const onPhone = new Set(phone.map(id));
  const onDesktop = new Set(desktop.map(id));
  const all = [...desktop, ...phone.filter((p) => !onDesktop.has(id(p)))];
  return (
    <ul className="pointer-events-none contents" aria-hidden>
      {all.map((p) => (
        <li
          key={id(p)}
          style={{ left: `${(p.x / frame.width) * 100}%`, top: `${(p.y / frame.height) * 100}%` }}
          className={cn(
            "pointer-events-none absolute size-0 text-xs text-muted-foreground",
            !onDesktop.has(id(p)) && "sm:hidden",
            !onPhone.has(id(p)) && "max-sm:hidden",
          )}
        >
          <span className="absolute -top-1 -left-1 size-2 bg-muted-foreground" />
          <span
            style={p.lift ? { top: p.lift } : undefined}
            className={cn(
              "map-halo absolute leading-4 whitespace-nowrap",
              p.side === "right" && "-top-2 left-2",
              p.side === "left" && "-top-2 right-2",
              p.lift !== 0 && "left-0 -translate-x-1/2 -translate-y-1/2",
            )}
          >
            <T k={`explore.map.places.${p.key}`} />
          </span>
        </li>
      ))}
    </ul>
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
