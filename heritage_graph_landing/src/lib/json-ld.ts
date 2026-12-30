import type { HeritageCategory, HeritageRecord } from "@/lib/heritage-record";
import { CATEGORY_PLURAL } from "@/lib/page-layout";

/** schema.org type per category. Deities and rituals have no closer type than Thing / Event. */
const SCHEMA_TYPE: Record<HeritageCategory, string> = {
  monuments: "LandmarksOrHistoricalBuildings",
  festivals: "Festival",
  deities: "Thing",
  persons: "Person",
  guthis: "Organization",
  rituals: "Event",
  places: "Place",
  traditions: "DefinedTerm",
  iconography: "VisualArtwork",
  events: "Event",
  objects: "CreativeWork",
  manuscripts: "Manuscript",
  documents: "CreativeWork",
};

export function recordUrl(siteUrl: string, slug: string): string {
  return `${siteUrl}/heritage/${slug}`;
}

/** Structured data for a record page: the entity itself plus its breadcrumb. */
export function recordJsonLd(record: HeritageRecord, siteUrl: string): object[] {
  const url = recordUrl(siteUrl, record.slug);
  const images = record.media.flatMap((m) => (m.mediumSrc || m.src ? [m.mediumSrc ?? m.src] : []));
  const entity: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": SCHEMA_TYPE[record.category],
    "@id": url,
    url,
    name: record.name,
    ...(record.nameNe ? { alternateName: record.nameNe } : {}),
    ...(record.summary ? { description: record.summary } : {}),
    ...(images.length > 0 ? { image: images } : {}),
    ...(record.wikidataId ? { sameAs: [`https://www.wikidata.org/entity/${record.wikidataId}`] } : {}),
    ...(record.coordinates && ["LandmarksOrHistoricalBuildings", "Place"].includes(SCHEMA_TYPE[record.category])
      ? { geo: { "@type": "GeoCoordinates", latitude: record.coordinates.lat, longitude: record.coordinates.lng } }
      : {}),
    ...(record.licence?.url
      ? { license: record.licence.url }
      : record.licence
        ? { license: record.licence.name }
        : record.dataLicence
          ? { license: "https://creativecommons.org/licenses/by/4.0/" }
          : {}),
    ...(record.item?.reference ? { identifier: record.item.reference } : {}),
    ...(record.item?.recordUrl ? { sameAs: [record.item.recordUrl] } : {}),
  };
  const breadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
      {
        "@type": "ListItem",
        position: 2,
        name: CATEGORY_PLURAL[record.category],
        item: `${siteUrl}/explore?category=${record.category}`,
      },
      { "@type": "ListItem", position: 3, name: record.name, item: url },
    ],
  };
  return [entity, breadcrumb];
}

/** JSON for a `<script type="application/ld+json">` body; `<` is escaped so data cannot close the tag. */
export function serializeJsonLd(data: object): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
