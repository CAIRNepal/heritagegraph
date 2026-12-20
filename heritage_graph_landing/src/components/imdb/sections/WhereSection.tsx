import Link from "next/link";
import { ExternalLink, MapPin, Navigation } from "lucide-react";

import { LocatorMap } from "@/components/imdb/LocatorMap";
import { Poster } from "@/components/imdb/Poster";
import { mapUrl } from "@/components/imdb/RecordSidebar";
import type { HeritageRecord, RecordCard } from "@/lib/heritage-record";
import { distanceNote, inNepalFrame, placeOf, whereLabel } from "@/lib/record-insights";

import { SectionFrame } from "./SectionFrame";

interface WhereSectionProps {
  record: HeritageRecord;
  /** Other records the catalogue finds for this record's place. */
  nearby: RecordCard[];
}

/**
 * Where the record is: a locator map of Nepal drawn from its coordinates,
 * the distance and direction from Kathmandu, a link out for directions, and
 * the other records the catalogue holds for the same place.
 */
export function WhereSection({ record, nearby }: WhereSectionProps) {
  const place = placeOf(record);
  const where = whereLabel(record);
  const at = record.coordinates;
  if (!at && !where) return null;
  const mappable = at && inNepalFrame(at);

  return (
    <SectionFrame id="where" title="Where it is">
      <div className="grid gap-6 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {mappable ? (
          <div className="flex items-center border bg-surface-low p-4 md:p-6">
            <LocatorMap lat={at.lat} lng={at.lng} label={place || record.name} />
          </div>
        ) : null}

        <div className={mappable ? "flex flex-col gap-5" : "flex flex-col gap-5 md:col-span-2"}>
          <div className="flex gap-3">
            <MapPin className="mt-1 size-5 shrink-0 text-brand-gold" aria-hidden />
            <div>
              <p className="font-serif text-2xl leading-tight">{where || "Place not recorded"}</p>
              {distanceNote(at) && <p className="mt-1 text-muted-foreground">{distanceNote(at)}</p>}
              {at && (
                <p className="mt-2 font-mono text-xs text-muted-foreground">
                  {at.lat.toFixed(4)}° N, {at.lng.toFixed(4)}° E
                </p>
              )}
            </div>
          </div>

          {at && (
            <a
              href={mapUrl(at.lat, at.lng)}
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 border px-4 py-2.5 text-sm hover:bg-surface-low hover:underline"
            >
              <Navigation className="size-4" aria-hidden />
              Open in OpenStreetMap
              <ExternalLink className="size-3.5 opacity-60" aria-hidden />
            </a>
          )}

          {nearby.length > 0 && place && (
            <div>
              <h3 className="label-caps text-muted-foreground">Also recorded in {place}</h3>
              <ul className="mt-3 divide-y border">
                {nearby.map((r) => (
                  <li key={r.slug}>
                    <Link href={`/heritage/${r.slug}`} className="group flex items-center gap-3 p-2 hover:bg-surface-low">
                      <Poster name={r.name} image={r.image} category={r.category} alt="" className="size-14 shrink-0 [&_span]:text-lg" />
                      <span className="min-w-0">
                        <span className="block truncate font-serif leading-snug group-hover:underline">{r.name}</span>
                        <span className="block text-xs text-muted-foreground">{r.type}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </SectionFrame>
  );
}
