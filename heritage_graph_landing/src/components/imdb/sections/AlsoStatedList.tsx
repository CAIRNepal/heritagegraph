"use client";

import { LicenceLink } from "@/components/imdb/LicenceLink";
import type { AlsoStated } from "@/lib/heritage-record";
import { useT } from "@/lib/use-t";

interface AlsoStatedListProps {
  statements: AlsoStated[];
}

/**
 * What other datasets say of this record. Kept apart from the record's own facts and
 * licence: each block names its dataset and the licence its text is under.
 */
export function AlsoStatedList({ statements }: AlsoStatedListProps) {
  const t = useT("recordSections");
  return (
    <section aria-labelledby="also-stated" className="space-y-3 border-t pt-6">
      <h3 id="also-stated" className="font-serif text-xl font-semibold">
        {t("sources.alsoStated")}
      </h3>
      <p className="max-w-prose text-sm text-muted-foreground">{t("sources.alsoStatedNote")}</p>
      {statements.map((s, i) => (
        <article key={`${s.source}-${i}`} className="border border-dashed">
          <header className="space-y-1 border-b border-dashed bg-surface-low p-4">
            <h4 className="break-words font-sans text-base font-medium">{s.source}</h4>
            {s.institution && <p className="text-sm text-muted-foreground">{s.institution}</p>}
            <p className="text-sm">
              {t("sources.alsoStatedLicence")} <LicenceLink licence={s.licence} />
            </p>
          </header>
          <dl className="divide-y text-sm">
            {s.facts.map((f) => (
              <div key={f.label} className="grid grid-cols-1 gap-1 p-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
                <dt className="text-muted-foreground">{f.label}</dt>
                <dd className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">
                  {f.url ? (
                    <a href={f.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                      {f.value}
                    </a>
                  ) : (
                    f.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
          {s.citation && (
            <p className="whitespace-pre-line border-t border-dashed p-3 text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {s.citation}
            </p>
          )}
        </article>
      ))}
    </section>
  );
}
