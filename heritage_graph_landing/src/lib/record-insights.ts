import { countryName } from "./countries";
import {
  LOCATION_PREDICATES,
  PLACELESS_CATEGORIES,
  type HeritageCategory,
  type HeritageRecord,
} from "@/lib/heritage-record";
import { NEPAL_OUTLINE, NEPAL_VIEW_BOUNDS } from "@/lib/nepal-outline";
import type { ItemEntry, ItemKey } from "@/lib/record-kinds";

/**
 * Facts the record page can work out from what a record already holds, so a
 * thin record still reads as a full one without anything being invented:
 * how long ago a dated record was made, where it sits in Nepal, and which
 * parts of the record are still empty.
 */

/** Kathmandu Durbar Square: the reference point a reader already knows. */
export const KATHMANDU = { name: "Kathmandu", lat: 27.7042, lng: 85.3067 } as const;

/** A plain four-digit (or shorter) CE year, e.g. "1806". Ranges, centuries and BCE dates are left alone. */
export function plainYear(value: string): number | undefined {
  const m = /^\s*(\d{3,4})\s*(CE|AD)?\s*$/i.exec(value);
  return m ? Number(m[1]) : undefined;
}

/** "220 years ago" for a plain year in the past; undefined for anything else. */
export function yearsAgo(value: string, now: Date = new Date()): string | undefined {
  const year = plainYear(value);
  if (year === undefined) return undefined;
  const n = now.getUTCFullYear() - year;
  if (n < 1) return undefined;
  return n === 1 ? "1 year ago" : `${n.toLocaleString("en-GB")} years ago`;
}

/** A translatable message: `t(key, values)` renders it in the interface language. */
export interface Msg {
  key: string;
  values?: Record<string, string | number>;
}

/** The same sentence as `yearsAgo`, as a message for the interface language. */
export function yearsAgoMessage(value: string, now: Date = new Date()): Msg | undefined {
  const year = plainYear(value);
  if (year === undefined) return undefined;
  const n = now.getUTCFullYear() - year;
  return n < 1 ? undefined : { key: "record.insights.yearsAgo", values: { count: n } };
}

/** Great-circle distance in kilometres. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const POINTS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"] as const;

/** The compass point from `from` to `to`, in eight directions. */
export function compassPoint(from: { lat: number; lng: number }, to: { lat: number; lng: number }): string {
  const rad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(rad(to.lng - from.lng)) * Math.cos(rad(to.lat));
  const x =
    Math.cos(rad(from.lat)) * Math.sin(rad(to.lat)) -
    Math.sin(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.cos(rad(to.lng - from.lng));
  const bearing = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return POINTS[Math.round(bearing / 45) % 8];
}

/** "About 185 km west of Kathmandu", or "In Kathmandu" within 5 km. */
export function fromKathmandu(at: { lat: number; lng: number }): string {
  const d = distanceKm(KATHMANDU, at);
  if (d < 5) return "In Kathmandu";
  const km = d < 20 ? Math.round(d) : Math.round(d / 5) * 5;
  return `About ${km} km ${compassPoint(KATHMANDU, at)} of Kathmandu`;
}

/** The same sentence as `fromKathmandu`, as a message for the interface language. */
export function fromKathmanduMessage(at: { lat: number; lng: number }): Msg {
  const d = distanceKm(KATHMANDU, at);
  if (d < 5) return { key: "record.insights.inKathmandu" };
  const km = d < 20 ? Math.round(d) : Math.round(d / 5) * 5;
  return { key: "record.insights.fromKathmandu", values: { km, point: compassPoint(KATHMANDU, at).replace("-", "_") } };
}

/** True when the point falls inside the map's frame of Nepal. */
export function inNepalFrame(at: { lat: number; lng: number }): boolean {
  const b = NEPAL_VIEW_BOUNDS;
  return at.lng >= b.west && at.lng <= b.east && at.lat >= b.south && at.lat <= b.north;
}

/** Project a point into an SVG box of the given width, keeping Nepal's proportions (equirectangular, cos-corrected). */
export function projector(width: number) {
  const b = NEPAL_VIEW_BOUNDS;
  const k = Math.cos((((b.north + b.south) / 2) * Math.PI) / 180);
  const scale = width / ((b.east - b.west) * k);
  // Rounded: server and browser differ in the last digits, which breaks hydration.
  const round = (v: number) => Math.round(v * 100) / 100;
  const height = round((b.north - b.south) * scale);
  const project = (lng: number, lat: number) =>
    [round((lng - b.west) * k * scale), round((b.north - lat) * scale)] as const;
  const outline = NEPAL_OUTLINE.map(([lng, lat]) => project(lng, lat).map((v) => v.toFixed(1)).join(",")).join(" ");
  return { width, height, project, outline };
}

/** The place a record is at: its location field, else its "located at" relation. */
export function placeOf(record: HeritageRecord): string {
  if (record.origin) return record.origin;
  const rel = record.relations.find((r) => r.direction === "out" && LOCATION_PREDICATES.has(r.predicate));
  return rel?.target.name ?? "";
}

/** The linked place record this one is in, the source for "also recorded in". */
export function containingPlace(record: HeritageRecord): { slug: string; name: string } | undefined {
  const rel = record.relations.find(
    (r) =>
      r.direction === "out" && LOCATION_PREDICATES.has(r.predicate) && r.target.slug && r.target.category === "places",
  );
  return rel?.target.slug ? { slug: rel.target.slug, name: rel.target.name } : undefined;
}

/**
 * The place line for a record: its place and country ("Tansen, Nepal"), the
 * country alone when no place is known, or "" when neither is.
 */
export function whereLabel(record: HeritageRecord): string {
  const place = placeOf(record);
  const country = record.country ? countryName(record.country) : "";
  if (!place) return PLACELESS_CATEGORIES.has(record.category) ? "" : country;
  if (!country || place.toLowerCase().includes(country.toLowerCase())) return place;
  return `${place}, ${country}`;
}

/** Distance from Kathmandu, only for points the Nepal map frames; elsewhere it says nothing useful. */
export function distanceNote(at: { lat: number; lng: number } | undefined): string | undefined {
  return at && inNepalFrame(at) ? fromKathmandu(at) : undefined;
}

/**
 * The same as `distanceNote`, as a message for the interface language. `name` is
 * the record's: Kathmandu's own page gives no distance from Kathmandu.
 */
export function distanceMessage(at: { lat: number; lng: number } | undefined, name?: string): Msg | undefined {
  if (name === KATHMANDU.name) return undefined;
  return at && inNepalFrame(at) ? fromKathmanduMessage(at) : undefined;
}

export interface Holding {
  key: string;
  label: string;
  /** What the record has, e.g. "1 photograph"; undefined when it has nothing here. */
  detail?: string;
  /** `detail` as a message, when it is wording of ours (a count, "Mapped") and not record data. */
  detailMsg?: Msg;
}

/**
 * What a record holds and what it still lacks, in the order a reader would
 * look for them. Drives the "What this record holds" panel and its invitations
 * to fill the gaps.
 */
export function holdings(record: HeritageRecord): Holding[] {
  return record.item ? itemHoldings(record, record.item) : holdingsOf(record);
}

function holdingsOf(record: HeritageRecord): Holding[] {
  // The record lists at most a page of links; the group totals count them all.
  const linkCount =
    record.relationGroups?.reduce((sum, g) => sum + g.total, 0) || record.relations.length;
  const photos = record.media.filter((m) => m.kind === "image").length;
  const paragraphs = (record.summary ? 1 : 0) + (record.essay?.paragraphs.length ?? 0);
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  // A one-line summary ("Hindu temple in Tansen, Nepal") is a label, not a description.
  const described = paragraphs > 1 || record.summary.length > 120;
  const items: Holding[] = [
    {
      key: "photo",
      label: "Photographs",
      detail: photos ? plural(photos, "photograph", "photographs") : undefined,
      detailMsg: photos ? { key: "record.holdingDetail.photos", values: { count: photos } } : undefined,
    },
    {
      key: "place",
      label: "Location",
      detail: record.coordinates ? "Mapped" : placeOf(record) || undefined,
      detailMsg: record.coordinates ? { key: "record.holdingDetail.mapped" } : undefined,
    },
    { key: "date", label: "Date", detail: record.period || undefined },
    // Asked only of records that may be Nepali: elsewhere it is not a gap.
    ...(!record.country || record.country === "NP"
      ? [{ key: "nepali", label: "Name in Nepali", detail: record.nameNe || undefined }]
      : []),
    {
      key: "history",
      label: "History and description",
      detail: described ? plural(paragraphs, "paragraph", "paragraphs") : undefined,
      detailMsg: described ? { key: "record.holdingDetail.paragraphs", values: { count: paragraphs } } : undefined,
    },
    {
      key: "links",
      label: "Connections",
      detail: linkCount ? plural(linkCount, "link", "links") : undefined,
      detailMsg: linkCount ? { key: "record.holdingDetail.links", values: { count: linkCount } } : undefined,
    },
    {
      key: "sources",
      label: "Sources",
      detail: record.citations.length ? [...new Set(record.citations.map((c) => c.name).filter(Boolean))].join(", ") || "Cited" : undefined,
      detailMsg:
        record.citations.length && ![...new Set(record.citations.map((c) => c.name).filter(Boolean))].length
          ? { key: "record.holdingDetail.cited" }
          : undefined,
    },
  ];
  // A tradition or a deity is not somewhere, so a missing location is not a gap.
  return PLACELESS_CATEGORIES.has(record.category)
    ? items.filter((h) => h.key !== "place" || h.detail)
    : items;
}

/** The parts of a catalogue entry, by kind: each is held when any of its fields is stated. */
const ITEM_PARTS: Partial<Record<HeritageCategory, [string, string, ItemKey[]][]>> = {
  manuscripts: [
    ["date", "Date", ["date", "dateText"]],
    ["script", "Script and language", ["script", "language"]],
    ["physical", "Physical description", ["material", "extent", "dimensions"]],
    ["content", "Subject and author", ["subject", "author", "completeness"]],
    ["keeper", "Keeper and number", ["keeper", "reference"]],
  ],
  objects: [
    ["type", "Type", ["type"]],
    ["date", "Date", ["date", "dateText"]],
    ["material", "Material and size", ["material", "technique", "dimensions"]],
    ["keeper", "Keeper and number", ["keeper", "reference"]],
  ],
  documents: [
    ["authors", "Authors", ["author"]],
    ["date", "Date", ["date", "dateText"]],
    ["publisher", "Publisher", ["publisher"]],
    ["identifier", "Identifier", ["identifier", "reference"]],
    ["access", "Access note", ["access"]],
  ],
};

function itemHoldings(record: HeritageRecord, item: ItemEntry): Holding[] {
  const parts: Holding[] = (ITEM_PARTS[record.category] ?? []).map(([key, label, fields]) => ({
    key,
    label,
    detail: [...new Set(item.facts.filter((f) => fields.includes(f.key)).map((f) => f.value))].join(", ") || undefined,
  }));
  // An object may also be somewhere and photographed; an empty row for either would ask for too much.
  const general = holdingsOf(record);
  const also = (key: string) => general.find((h) => h.key === key && (h.detail || key === "links" || key === "sources"));
  const holder: Holding = {
    key: "holder",
    label: "Holder's own page",
    ...(item.recordUrl ? { detail: "Linked", detailMsg: { key: "record.holdingDetail.linked" } } : {}),
  };
  return [...parts, also("photo"), also("place"), also("history"), holder, also("links"), also("sources")].filter(
    (h): h is Holding => Boolean(h),
  );
}
