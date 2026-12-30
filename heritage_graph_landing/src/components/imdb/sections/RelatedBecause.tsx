"use client";

import Link from "next/link";

import { HgIcon, type HgIconName } from "@/components/hg-icon";
import { Poster } from "@/components/imdb/Poster";
import { SectionFrame } from "@/components/imdb/sections/SectionFrame";
import type { RelatedRecord, SharedKind } from "@/lib/record-source";
import { useT } from "@/lib/use-t";

const ICONS: Record<SharedKind, HgIconName> = {
  deity: "deity",
  festival: "festival",
  location: "place",
  tradition: "oral-history",
};

/** Records that share a deity, festival, place or tradition with this one, saying which. */
export function RelatedBecause({ records }: { records: RelatedRecord[] }) {
  const t = useT("record.related");
  if (records.length === 0) return null;
  return (
    <SectionFrame id="related-because" title={t("title")}>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
        {records.map((r) => (
          <li key={r.slug} className="flex min-w-0 flex-col border bg-surface-low [overflow-wrap:anywhere]">
            <Link href={`/heritage/${r.slug}`} className="group block">
              <Poster name={r.name} image={r.image} category={r.category} className="aspect-video w-full" />
              <span className="block px-3 pt-3 font-serif text-lg leading-5 group-hover:underline">{r.name}</span>
              <span className="block px-3 pt-1 text-xs text-muted-foreground">{r.type}</span>
            </Link>
            <ul className="mt-3 space-y-1 border-t p-3 text-sm">
              {r.because.map((shared) => (
                <li key={`${shared.kind}-${shared.slug}`} className="flex items-start gap-2">
                  <HgIcon name={ICONS[shared.kind]} className="mt-0.5 size-4 shrink-0 text-brand-gold" aria-hidden />
                  <span className="min-w-0 leading-6">
                    <span className="text-muted-foreground">{t(shared.kind)} </span>
                    <Link href={`/heritage/${shared.slug}`} className="inline-flex min-h-6 items-center underline underline-offset-2">
                      {shared.name}
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </SectionFrame>
  );
}
