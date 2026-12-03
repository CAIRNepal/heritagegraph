import Link from "next/link";

import { Poster } from "@/components/imdb/Poster";
import { ShareCite } from "@/components/imdb/ShareCite";
import type { HeritageRecord } from "@/lib/heritage-record";
import type { PageLayout } from "@/lib/page-layout";

interface RecordHeroProps {
  record: HeritageRecord;
  layout: PageLayout;
}

/** Breadcrumb, names, key facts, the lead image with its credit, and the summary. */
export function RecordHero({ record, layout }: RecordHeroProps) {
  const lead = record.media[0];

  return (
    <header className="bg-tertiary text-primary-foreground">
      <div className="mx-auto max-w-7xl px-5 py-8 md:px-8">
        <nav aria-label="Breadcrumb" className="mb-4 text-sm opacity-80">
          <ol className="flex flex-wrap gap-x-2">
            {layout.breadcrumb.map((b, i) => (
              <li key={b.label} className="flex gap-2">
                {i > 0 && <span aria-hidden>/</span>}
                {b.href ? (
                  <Link href={b.href} className="hover:underline">
                    {b.label}
                  </Link>
                ) : (
                  <span aria-current="page">{b.label}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-4xl md:text-5xl">{record.name}</h1>
            {record.nameNe && (
              <p className="mt-1 text-lg opacity-80" lang="ne">
                {record.nameNe}
              </p>
            )}
          </div>
          <ShareCite title={record.name} slug={record.slug} />
        </div>

        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm opacity-80">
          <div className="flex gap-2">
            <dt className="sr-only">Type</dt>
            <dd>{record.type}</dd>
          </div>
          {layout.facts.map((f) => (
            <div key={f.label} className="flex gap-2">
              <dt className="opacity-70">{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>

        {lead?.thumbSrc || lead?.mediumSrc || lead?.src ? (
          <figure className="mt-6">
            <Poster
              name={record.name}
              image={lead}
              size="medium"
              priority
              className="aspect-video max-h-[28rem] w-full"
            />
            <figcaption className="mt-1 text-xs opacity-70">
              {lead.credit} ·{" "}
              {lead.sourceUrl ? (
                <a href={lead.sourceUrl} rel="noopener noreferrer" className="underline">
                  {lead.licence}
                </a>
              ) : (
                lead.licence
              )}
            </figcaption>
          </figure>
        ) : null}

        {record.summary && <p className="mt-5 max-w-[65ch] font-serif text-lg opacity-90">{record.summary}</p>}

        {record.themes.length > 0 && (
          <ul className="mt-5 flex flex-wrap gap-2" aria-label="Traditions">
            {record.themes.map((t) => (
              <li key={`${t.kind}-${t.label}`} className="border border-current/40 px-3 py-1 text-sm">
                {t.label}
              </li>
            ))}
          </ul>
        )}
      </div>
    </header>
  );
}
