import { CircleCheck, CircleDashed, FileJson, Plus } from "lucide-react";

import { PUBLIC_API_URL } from "@/lib/config";
import { contributeHref, HOLDING_INTENT } from "@/lib/contribute-links";
import type { HeritageRecord } from "@/lib/heritage-record";
import { holdings } from "@/lib/record-insights";
import { cn } from "@/lib/utils";

interface BlockProps {
  id: string;
  title: string;
  children: React.ReactNode;
}

function Block({ id, title, children }: BlockProps) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <h2 id={id} className="border-b pb-2 text-xl">
        {title}
      </h2>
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

/**
 * How complete the record is, part by part: what it holds, and an invitation
 * to add each thing it lacks. A thin record says so plainly instead of
 * looking finished.
 */
function Holdings({ record }: RecordSidebarProps) {
  const items = holdings(record);
  const held = items.filter((h) => h.detail).length;
  return (
    <Block id="holds-h" title="What this record holds">
      <div>
        <p className="flex items-baseline gap-2">
          <span className="font-serif text-4xl leading-none">{held}</span>
          <span className="text-sm text-muted-foreground">of {items.length} parts documented</span>
        </p>
        <div className="mt-3 flex gap-1" aria-hidden>
          {items.map((h) => (
            <span key={h.key} className={cn("h-1.5 flex-1", h.detail ? "bg-brand-teal" : "bg-surface-high")} />
          ))}
        </div>
      </div>
      <ul className="divide-y border text-sm">
        {items.map((h) => (
          <li key={h.key} className="flex items-center gap-3 px-3 py-2.5">
            {h.detail ? (
              <CircleCheck className="size-4 shrink-0 text-brand-teal" aria-label="Documented" />
            ) : (
              <CircleDashed className="size-4 shrink-0 text-muted-foreground" aria-label="Missing" />
            )}
            <span className={cn("min-w-0 flex-1", !h.detail && "text-muted-foreground")}>{h.label}</span>
            {h.detail ? (
              <span className="max-w-[45%] truncate text-right text-xs text-muted-foreground" title={h.detail}>
                {h.detail}
              </span>
            ) : (
              <a
                href={contributeHref(record.ref, HOLDING_INTENT[h.key] ?? "edit")}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent underline-offset-4 hover:underline"
              >
                <Plus className="size-3.5" aria-hidden />
                Add
                <span className="sr-only"> {h.label.toLowerCase()}</span>
              </a>
            )}
          </li>
        ))}
      </ul>
    </Block>
  );
}

/** How complete the record is, what it is, where its data comes from, and how to reuse it. */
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
            <a href={record.ontology.crmIri} rel="noopener noreferrer" className="underline underline-offset-2 hover:decoration-2">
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
          className="underline underline-offset-2 hover:decoration-2"
        >
          {record.wikidataId}
        </a>
      ),
    });
  }
  for (const [label, href, text] of [
    ["DBpedia", record.dbpediaUrl, record.dbpediaUrl?.split("/").pop()],
    ["Wikipedia", record.wikipediaUrl, record.wikipediaUrl?.split("/").pop()],
  ] as const) {
    if (!href || !text) continue;
    rows.push({
      label,
      value: (
        <a href={href} rel="noopener noreferrer" className="underline underline-offset-2 hover:decoration-2">
          {decodeURIComponent(text).replace(/_/g, " ")}
        </a>
      ),
    });
  }
  if (record.slug !== record.wikidataId) rows.push({ label: "Record ID", value: record.slug });
  if (record.dataLicence) rows.push({ label: "Reuse", value: record.dataLicence });
  if (record.updatedAt && formatDate(record.updatedAt)) {
    rows.push({ label: "Updated", value: formatDate(record.updatedAt) });
  }

  return (
    <aside className="space-y-10 lg:sticky lg:top-36 lg:self-start" aria-label="About this record">
      <Holdings record={record} />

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
          className="flex items-center justify-center gap-2 border px-4 py-2.5 text-sm hover:bg-surface-low hover:underline"
        >
          <FileJson className="size-4" aria-hidden />
          View as open data (JSON)
        </a>
      </Block>
    </aside>
  );
}
