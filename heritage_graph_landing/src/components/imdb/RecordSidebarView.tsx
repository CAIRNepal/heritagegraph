"use client";

import { CircleCheck, CircleDashed, FileJson, Plus } from "lucide-react";

import { RecordLicence } from "@/components/imdb/RecordLicence";
import { PUBLIC_API_URL } from "@/lib/config";
import { contributeHref, HOLDING_INTENT } from "@/lib/contribute-links";
import type { HeritageRecord } from "@/lib/heritage-record";
import { holdings } from "@/lib/record-insights";
import { useT } from "@/lib/use-t";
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

interface RecordSidebarViewProps {
  record: HeritageRecord;
}

function formatDate(iso: string, locale: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

/**
 * How complete the record is, part by part: what it holds, and an invitation
 * to add each thing it lacks. A thin record says so plainly instead of
 * looking finished.
 */
function Holdings({ record }: RecordSidebarViewProps) {
  const t = useT("record.sidebar");
  const tr = useT();
  const items = holdings(record);
  const held = items.filter((h) => h.detail).length;
  return (
    <Block id="holds-h" title={t("holdsTitle")}>
      <div>
        <p className="flex items-baseline gap-2">
          <span className="font-serif text-4xl leading-none">{held}</span>
          <span className="text-sm text-muted-foreground">{t("partsDocumented", { total: items.length })}</span>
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
              <CircleCheck className="size-4 shrink-0 text-brand-teal" aria-label={t("documented")} />
            ) : (
              <CircleDashed className="size-4 shrink-0 text-muted-foreground" aria-label={t("missing")} />
            )}
            <span className={cn("min-w-0 flex-1", !h.detail && "text-muted-foreground")}>{t(`holding.${h.key}`)}</span>
            {h.detail ? (
              <span
                className="max-w-[45%] truncate text-right text-xs text-muted-foreground"
                title={h.detailMsg ? tr(h.detailMsg.key, h.detailMsg.values) : h.detail}
              >
                {h.detailMsg ? tr(h.detailMsg.key, h.detailMsg.values) : h.detail}
              </span>
            ) : (
              <a
                href={contributeHref(record.ref, HOLDING_INTENT[h.key] ?? "edit")}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent underline-offset-4 hover:underline"
              >
                <Plus className="size-3.5" aria-hidden />
                {t("add")}
                <span className="sr-only">{t("addWhat", { label: t(`holding.${h.key}`).toLocaleLowerCase(t.locale === "tr" ? "tr-TR" : "en") })}</span>
              </a>
            )}
          </li>
        ))}
      </ul>
    </Block>
  );
}

/** How complete the record is, what it is, where its data comes from, and how to reuse it. */
export function RecordSidebarView({ record }: RecordSidebarViewProps) {
  const t = useT("record.sidebar");
  const rows: { label: string; value: React.ReactNode }[] = [];
  if (record.ontology) {
    rows.push({
      label: t("kindOfRecord"),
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
  if (record.slug !== record.wikidataId) rows.push({ label: t("recordId"), value: record.slug });
  if (record.licence || record.dataLicence) rows.push({ label: t("reuse"), value: <RecordLicence record={record} /> });
  const dateLocale = t.locale === "tr" ? "tr-TR" : "en-GB";
  if (record.updatedAt && formatDate(record.updatedAt, dateLocale)) {
    rows.push({ label: t("updated"), value: formatDate(record.updatedAt, dateLocale) });
  }

  return (
    <aside className="space-y-10 lg:sticky lg:top-36 lg:self-start" aria-label={t("aboutTitle")}>
      <Holdings record={record} />

      <Block id="about-h" title={t("aboutTitle")}>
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
          {t("openData")}
        </a>
      </Block>
    </aside>
  );
}
