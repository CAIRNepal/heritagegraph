import { RecordSidebarView } from "@/components/imdb/RecordSidebarView";
import type { HeritageRecord } from "@/lib/heritage-record";

interface RecordSidebarProps {
  record: HeritageRecord;
}

/** Link for a place on OpenStreetMap, so a visitor can get directions with any app. */
export function mapUrl(lat: number, lng: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
}

/** How complete the record is, what it is, where its data comes from, and how to reuse it. */
export function RecordSidebar({ record }: RecordSidebarProps) {
  return <RecordSidebarView record={record} />;
}
