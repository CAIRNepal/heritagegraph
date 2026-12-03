import { APP_URL, PUBLIC_API_URL } from "@/lib/config";
import type { HeritageRecord } from "@/lib/heritage-record";

interface BlockProps {
  id: string;
  title: string;
  children: React.ReactNode;
}

function Block({ id, title, children }: BlockProps) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div className="border-l-4 border-accent pl-3">
        <h2 id={id} className="text-xl">
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}

interface RecordSidebarProps {
  record: HeritageRecord;
}

/** Link for a place on OpenStreetMap, so a visitor can get directions with any app. */
export function mapUrl(lat: number, lng: number): string {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

/** What this record is, where its data comes from, and how to reuse it. */
export function RecordSidebar({ record }: RecordSidebarProps) {
  const rows: { label: string; value: React.ReactNode }[] = [];
  if (record.ontology) {
    rows.push({
      label: "Kind of record",
      value: (
        <>
          {record.ontology.classLabel}
          <span className="block text-xs text-muted-foreground">
            CIDOC-CRM:{" "}
            <a href={record.ontology.crmIri} rel="noopener noreferrer" className="underline hover:text-accent">
              {record.ontology.crmLabel}
            </a>
          </span>
        </>
      ),
    });
  }
  if (record.wikidataId) {
    rows.push({
      label: "Wikidata",
      value: (
        <a
          href={`https://www.wikidata.org/wiki/${record.wikidataId}`}
          rel="noopener noreferrer"
          className="underline hover:text-accent"
        >
          {record.wikidataId}
        </a>
      ),
    });
  }
  rows.push({ label: "Record ID", value: record.slug });
  if (record.dataLicence) rows.push({ label: "Reuse", value: record.dataLicence });
  if (record.updatedAt && formatDate(record.updatedAt)) {
    rows.push({ label: "Updated", value: formatDate(record.updatedAt) });
  }

  return (
    <aside className="space-y-8" aria-label="About this record">
      <a
        href={`${APP_URL}/contribute`}
        className="block bg-primary px-4 py-3 text-center text-sm text-primary-foreground hover:bg-primary-container"
      >
        Contribute to this record
      </a>

      {record.coordinates && (
        <Block id="where-h" title="Location">
          <p className="text-sm text-muted-foreground">
            {record.coordinates.lat.toFixed(5)}, {record.coordinates.lng.toFixed(5)}
          </p>
          <a
            href={mapUrl(record.coordinates.lat, record.coordinates.lng)}
            rel="noopener noreferrer"
            className="block border px-4 py-2 text-center text-sm hover:text-accent"
          >
            View on map
          </a>
        </Block>
      )}

      <Block id="about-h" title="About this record">
        <dl className="divide-y border bg-surface-low text-sm">
          {rows.map((r) => (
            <div key={r.label} className="grid grid-cols-[6.5rem_1fr] gap-3 p-3">
              <dt className="label-caps text-muted-foreground">{r.label}</dt>
              <dd className="min-w-0 break-words">{r.value}</dd>
            </div>
          ))}
        </dl>
        <a
          href={`${PUBLIC_API_URL}/api/v1/cidoc/public/records/${encodeURIComponent(record.slug)}/`}
          rel="noopener noreferrer"
          className="block border px-4 py-2 text-center text-sm hover:text-accent"
        >
          View as open data (JSON)
        </a>
      </Block>
    </aside>
  );
}
