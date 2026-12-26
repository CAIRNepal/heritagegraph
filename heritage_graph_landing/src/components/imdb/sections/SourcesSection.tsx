import { ArchiveX, BookMarked, ExternalLink, ScrollText } from "lucide-react";

import type { FieldProvenance, HeritageRecord, SourceCitation } from "@/lib/heritage-record";

interface SourcesSectionProps {
  record: HeritageRecord;
}

function formatDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Who and what a source is, in one line: author, year, kind, language, licence. */
export function sourceFacts(s: SourceCitation): string[] {
  return [s.author, s.year, s.sourceType, s.language, s.licence].filter((v): v is string => Boolean(v));
}

function SourceItem({ source }: { source: SourceCitation }) {
  const title = source.name || "Cited on the record";
  const facts = sourceFacts(source);

  if (source.removed) {
    const when = formatDate(source.removedAt);
    return (
      <li className="space-y-2 border border-dashed bg-surface-low p-4" data-removed>
        <p className="flex flex-wrap items-center gap-2">
          <span className="label-caps inline-flex items-center gap-1.5 border border-current px-2 py-0.5 text-muted-foreground">
            <ArchiveX className="size-3.5" aria-hidden />
            Removed
          </span>
          <span className="font-serif text-lg text-muted-foreground">{title}</span>
        </p>
        <p className="text-sm">
          This source has been removed{when ? ` on ${when}` : ""}.
          {source.removalReason ? ` Reason: ${source.removalReason}` : " No reason was recorded."}
        </p>
        {source.citation && (
          <p className="text-sm text-muted-foreground">
            Kept as part of this record&apos;s provenance, as it was cited: <q>{source.citation}</q>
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
          Open the source
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      )}
    </li>
  );
}

function FieldRows({ rows }: { rows: FieldProvenance[] }) {
  return (
    <div className="space-y-2">
      <h3 className="label-caps text-muted-foreground">Where individual fields came from</h3>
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
  const sources = record.citations;
  const active = sources.filter((s) => !s.removed);
  const fields = record.fieldProvenance ?? [];
  const updated = formatDate(record.updatedAt);

  return (
    <div className="space-y-6">
      {sources.length === 0 ? (
        <p className="flex items-start gap-2 border border-dashed p-4 text-sm text-muted-foreground">
          <ScrollText className="mt-0.5 size-4 shrink-0" aria-hidden />
          No source has been recorded for this record yet. Treat what it says as unverified until one is added.
        </p>
      ) : (
        <>
          {active.length === 0 && (
            <p role="status" className="border border-dashed p-4 text-sm">
              Every source this record cited has been removed. It is kept below so the history is not lost, but
              nothing currently supports this record.
            </p>
          )}
          <ol className="space-y-3">
            {sources.map((s, i) => (
              <SourceItem key={`${s.kind ?? "s"}-${s.name}-${i}`} source={s} />
            ))}
          </ol>
        </>
      )}

      {fields.length > 0 && <FieldRows rows={fields} />}

      <dl className="divide-y border text-sm">
        {record.dataLicence && (
          <div className="grid grid-cols-1 gap-1 p-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
            <dt className="label-caps text-muted-foreground">Data licence</dt>
            <dd className="min-w-0 break-words">{record.dataLicence}</dd>
          </div>
        )}
        <div className="grid grid-cols-1 gap-1 p-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="label-caps text-muted-foreground">Identifier</dt>
          <dd className="min-w-0 break-words">{record.wikidataId ?? record.slug}</dd>
        </div>
        {updated && (
          <div className="grid grid-cols-1 gap-1 p-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
            <dt className="label-caps text-muted-foreground">Last updated</dt>
            <dd>{updated}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
