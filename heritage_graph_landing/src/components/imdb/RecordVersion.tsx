import Link from "next/link";
import { History } from "lucide-react";

import type { RecordVersion, ShownVersion } from "@/lib/heritage-record";

/** A version's permanent address: what a citation of that version links to. */
export function versionHref(slug: string, number: number): string {
  return `/heritage/${encodeURIComponent(slug)}/v/${number}`;
}

export function formatVersionDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

interface OlderVersionNoticeProps {
  slug: string;
  version: ShownVersion;
}

/**
 * Shown above an older version: the reader followed a citation, so the page is
 * the record as cited, and the newest version is one link away.
 */
export function OlderVersionNotice({ slug, version }: OlderVersionNoticeProps) {
  const date = formatVersionDate(version.publishedAt);
  return (
    <div role="note" className="mb-6 flex flex-wrap items-baseline gap-x-4 gap-y-2 border border-current/30 p-3 text-sm">
      <History className="size-4 shrink-0 translate-y-0.5 text-brand-gold" aria-hidden />
      <p className="min-w-0 flex-1">
        You are reading <strong>version {version.number}</strong>
        {date && <> of this record, published {date}</>}. This is the record as it was cited; it has been
        updated since.
      </p>
      <Link href={`/heritage/${encodeURIComponent(slug)}`} className="underline underline-offset-4">
        Read the current version ({version.latest})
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
  const date = formatVersionDate(shown.publishedAt);
  return (
    <details className="group text-sm">
      <summary className="inline-flex cursor-pointer list-none items-center gap-2 opacity-80 hover:opacity-100 [&::-webkit-details-marker]:hidden">
        <History className="size-4 text-brand-gold" aria-hidden />
        <span>
          Version {shown.number}
          {date && <> · published {date}</>}
        </span>
        {versions.length > 1 && <span className="underline underline-offset-4">History ({versions.length})</span>}
      </summary>
      {versions.length > 0 && (
        <ol className="mt-3 divide-y divide-current/20 border border-current/20" aria-label="Published versions">
          {versions.map((v) => {
            const current = v.number === shown.number;
            return (
              <li key={v.number} className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-3 p-2.5">
                {current ? (
                  <span aria-current="page" className="font-semibold">
                    Version {v.number}
                  </span>
                ) : (
                  <Link href={versionHref(slug, v.number)} className="underline underline-offset-4">
                    Version {v.number}
                  </Link>
                )}
                <span className="min-w-0 opacity-85">
                  {[formatVersionDate(v.publishedAt), v.summary, v.photoCount ? `${v.photoCount} photo${v.photoCount === 1 ? "" : "s"}` : ""]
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
