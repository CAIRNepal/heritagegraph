import Link from "next/link";
import { History } from "lucide-react";

import type { RecordVersion, ShownVersion } from "@/lib/heritage-record";
import { useT } from "@/lib/use-t";

/** A version's permanent address: what a citation of that version links to. */
export function versionHref(slug: string, number: number): string {
  return `/heritage/${encodeURIComponent(slug)}/v/${number}`;
}

export function formatVersionDate(iso: string, locale: string = "en-GB"): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

interface OlderVersionNoticeProps {
  slug: string;
  version: ShownVersion;
}

/**
 * Shown above an older version: the reader followed a citation, so the page is
 * the record as cited, and the newest version is one link away.
 * Uses the interface translator, so render it from a client component (RecordHero is one).
 */
export function OlderVersionNotice({ slug, version }: OlderVersionNoticeProps) {
  const t = useT("record.version");
  const date = formatVersionDate(version.publishedAt, t.locale === "tr" ? "tr-TR" : "en-GB");
  return (
    <div role="note" className="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-2 border border-current/30 p-3 text-sm">
      <History className="size-4 shrink-0 translate-y-0.5 text-brand-gold" aria-hidden />
      <p className="min-w-0 flex-1">
        {t("reading")}
        <strong>{t("readingStrong", { number: version.number })}</strong>
        {date ? t("readingTail", { date }) : t("readingTailNoDate")} {t("citedNote")}
      </p>
      <Link href={`/heritage/${encodeURIComponent(slug)}`} className="underline underline-offset-4">
        {t("readCurrent", { latest: version.latest })}
      </Link>
    </div>
  );
}

interface VersionHistoryProps {
  slug: string;
  shown: ShownVersion;
  versions: RecordVersion[];
}

/** "Version 3 · 17 Dec 2026", opening onto every published version with what changed. */
export function VersionHistory({ slug, shown, versions }: VersionHistoryProps) {
  const t = useT("record.version");
  const dateLocale = t.locale === "tr" ? "tr-TR" : "en-GB";
  const date = formatVersionDate(shown.publishedAt, dateLocale);
  return (
    <details className="group text-sm">
      <summary className="inline-flex cursor-pointer list-none items-center gap-2 opacity-80 hover:opacity-100 [&::-webkit-details-marker]:hidden">
        <History className="size-4 text-brand-gold" aria-hidden />
        <span>
          {t("versionN", { number: shown.number })}
          {date && t("publishedOn", { date })}
        </span>
        {versions.length > 1 && <span className="underline underline-offset-4">{t("history", { count: versions.length })}</span>}
      </summary>
      {versions.length > 0 && (
        <ol className="mt-3 divide-y divide-current/20 border border-current/20" aria-label={t("listLabel")}>
          {versions.map((v) => {
            const current = v.number === shown.number;
            return (
              <li key={v.number} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-3 p-2.5">
                {current ? (
                  <span aria-current="page" className="font-semibold">
                    {t("versionN", { number: v.number })}
                  </span>
                ) : (
                  <Link href={versionHref(slug, v.number)} className="underline underline-offset-4">
                    {t("versionN", { number: v.number })}
                  </Link>
                )}
                <span className="min-w-0 opacity-85">
                  {[formatVersionDate(v.publishedAt, dateLocale), v.summary, v.photoCount ? t("photos", { count: v.photoCount }) : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </details>
  );
}
