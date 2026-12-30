"use client";

import { ArchiveX, BookMarked, ExternalLink, ScrollText } from "lucide-react";

import { AlsoStatedList } from "@/components/imdb/sections/AlsoStatedList";
import { HolderLink } from "@/components/imdb/HolderLink";
import { RecordLicence } from "@/components/imdb/RecordLicence";
import type { FieldProvenance, HeritageRecord, SourceCitation } from "@/lib/heritage-record";
import { useT } from "@/lib/use-t";

interface SourcesSectionProps {
  record: HeritageRecord;
}

function formatDate(iso: string | undefined, locale: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Who and what a source is, in one line: author, year, kind, language, licence. */
export function sourceFacts(s: SourceCitation): string[] {
  return [s.author, s.year, s.sourceType, s.language, s.licence].filter((v): v is string => Boolean(v));
}

function SourceItem({ source }: { source: SourceCitation }) {
  const t = useT("recordSections");
  const title = source.name || t("sources.citedOnRecord");
  const facts = sourceFacts(source);

  if (source.removed) {
    const when = formatDate(source.removedAt, t.locale);
    return (
      <li className="space-y-2 border border-dashed bg-surface-low p-4" data-removed>
        <p className="flex flex-wrap items-center gap-2">
          <span className="label-caps inline-flex items-center gap-1.5 border border-current px-2 py-0.5 text-muted-foreground">
            <ArchiveX className="size-3.5" aria-hidden />
            {t("sources.removed")}
          </span>
          <span className="font-serif text-lg text-muted-foreground">{title}</span>
        </p>
        <p className="text-sm">
          {when ? t("sources.removedOn", { date: when }) : t("sources.removedPlain")}
          {source.removalReason
            ? ` ${t("sources.reason", { reason: source.removalReason })}`
            : ` ${t("sources.noReason")}`}
        </p>
        {source.citation && (
          <p className="text-sm text-muted-foreground">
            {t("sources.kept")} <q>{source.citation}</q>
          </p>
        )}
        {facts.length > 0 && <p className="text-xs text-muted-foreground">{facts.join(" · ")}</p>}
      </li>
    );
  }

  return (
    <li className="space-y-2 border p-4">
      <p className="flex items-start gap-2 font-sans text-lg">
        <BookMarked className="mt-1 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 break-words">{title}</span>
      </p>
      {source.citation && <p className="whitespace-pre-line break-words text-sm">{source.citation}</p>}
      {facts.length > 0 && <p className="text-xs text-muted-foreground">{facts.join(" · ")}</p>}
      {source.url && (
        <a
          href={source.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm underline underline-offset-4"
        >
          <ExternalLink className="size-3.5" aria-hidden />
          {t("sources.open")}
          <span className="sr-only"> ({t("sources.newTab")})</span>
        </a>
      )}
    </li>
  );
}

function FieldRows({ rows }: { rows: FieldProvenance[] }) {
  const t = useT("recordSections");
  return (
    <div className="space-y-2">
      <h3 className="label-caps text-muted-foreground">{t("sources.fieldsHeading")}</h3>
      <dl className="divide-y border">
        {rows.map((r) => (
          <div key={r.field} className="grid grid-cols-1 gap-1 p-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
            <dt className="text-muted-foreground">{r.label}</dt>
            <dd className="min-w-0 break-words">{r.note}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/**
 * The record's evidence trail, in one place that is always on the page: every source (with link,
 * author, year, kind and licence), sources that have since been removed (kept, labelled, with the
 * reason), where single fields came from, and the licence and revision of the data itself.
 * A record with no recorded source says so instead of showing nothing.
 */
export function SourcesSection({ record }: SourcesSectionProps) {
  const t = useT("recordSections");
  const sources = record.citations;
  const active = sources.filter((s) => !s.removed);
  const fields = record.fieldProvenance ?? [];
  const updated = formatDate(record.updatedAt, t.locale);

  return (
    <div className="space-y-6">
      {sources.length === 0 ? (
        <p className="flex items-start gap-2 border border-dashed p-4 text-sm text-muted-foreground">
          <ScrollText className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t("sources.none")}
        </p>
      ) : (
        <>
          {active.length === 0 && (
            <p role="status" className="border border-dashed p-4 text-sm">
              {t("sources.allRemoved")}
            </p>
          )}
          <ol className="space-y-3">
            {sources.map((s, i) => (
              <SourceItem key={`${s.kind ?? "s"}-${s.name}-${i}`} source={s} />
            ))}
          </ol>
        </>
      )}

      {record.item?.recordUrl && <HolderLink href={record.item.recordUrl} plain />}

      {fields.length > 0 && <FieldRows rows={fields} />}

      <dl className="divide-y border text-sm">
        {(record.licence || record.dataLicence) && (
          <div className="grid grid-cols-1 gap-1 p-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
            <dt className="label-caps text-muted-foreground">{t("sources.dataLicence")}</dt>
            <dd className="min-w-0 break-words">
              <RecordLicence record={record} />
            </dd>
          </div>
        )}
        <div className="grid grid-cols-1 gap-1 p-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="label-caps text-muted-foreground">{t("sources.identifier")}</dt>
          <dd className="min-w-0 break-words">{record.wikidataId ?? record.slug}</dd>
        </div>
        {updated && (
          <div className="grid grid-cols-1 gap-1 p-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
            <dt className="label-caps text-muted-foreground">{t("sources.lastUpdated")}</dt>
            <dd>{updated}</dd>
          </div>
        )}
      </dl>

      {record.alsoStated && record.alsoStated.length > 0 && <AlsoStatedList statements={record.alsoStated} />}
    </div>
  );
}
