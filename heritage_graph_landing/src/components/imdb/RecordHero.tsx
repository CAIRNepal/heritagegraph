import Link from "next/link";

import { Poster } from "@/components/imdb/Poster";
import { ShareCite } from "@/components/imdb/ShareCite";
import type { HeritageRecord } from "@/lib/heritage-record";
import { CATEGORY_LABEL, type PageLayout } from "@/lib/page-layout";
import { cn } from "@/lib/utils";

interface RecordHeroProps {
  record: HeritageRecord;
  layout: PageLayout;
}

/** Breadcrumb, names, facts, badges, key people, where-to-see-it. No ratings. */
export function RecordHero({ record, layout }: RecordHeroProps) {
  const count = (kind: string) => record.media.filter((m) => m.kind === kind).length;
  const tiles = [
    { label: "Images", n: count("image") },
    { label: "Videos", n: count("video") },
    { label: "Audio", n: count("audio") },
    { label: "3D models", n: count("3d") },
  ].filter((t) => t.n > 0);
  const keyPeople = record.people.slice(0, 3);
  const visit = record.visit;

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
            <p className="mt-1 text-lg opacity-80">
              <span lang="ne">{record.nameNe}</span> ({record.transliteration})
            </p>
          </div>
          <ShareCite title={record.name} slug={record.slug} />
        </div>

        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm opacity-80">
          <div className="flex gap-2">
            <dt className="sr-only">Type</dt>
            <dd>{CATEGORY_LABEL[record.category]}</dd>
          </div>
          {layout.facts.map((f) => (
            <div key={f.label} className="flex gap-2">
              <dt className="opacity-70">{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>

        {layout.badges.length > 0 && (
          <ul className="mt-4 flex flex-wrap gap-2" aria-label="Significance and condition">
            {layout.badges.map((b) => (
              <li
                key={b.label}
                className={cn(
                  "border px-3 py-1 text-sm",
                  b.kind === "significance" ? "border-current font-semibold" : "border-current/50",
                )}
              >
                {b.label}
              </li>
            ))}
          </ul>
        )}

        <div className="mt-6 grid gap-2 md:grid-cols-[1fr_220px]">
          <Poster
            name={record.name}
            caption={record.media[0]?.caption}
            alt={record.media[0]?.alt}
            className="aspect-video md:aspect-auto md:min-h-72"
          />
          {tiles.length > 0 && (
            <ul className="grid grid-cols-2 gap-2 md:grid-cols-1">
              {tiles.map((t) => (
                <li
                  key={t.label}
                  className="flex flex-col items-center justify-center border border-current/30 p-4 text-center"
                >
                  <span className="text-2xl font-semibold">{t.n}</span>
                  <span className="label-caps opacity-70">{t.label}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <p className="mt-5 max-w-[65ch] font-serif text-lg opacity-90">{record.summary}</p>

        {(keyPeople.length > 0 || visit) && (
          <div className="mt-5 grid gap-6 md:grid-cols-2">
            {keyPeople.length > 0 && (
              <section aria-labelledby="key-people-h">
                <h2 id="key-people-h" className="label-caps mb-2 opacity-70">
                  Key people
                </h2>
                <ul className="space-y-1 text-sm">
                  {keyPeople.map((p) => (
                    <li key={p.name}>
                      <span className="opacity-70">{p.role}: </span>
                      {p.slug ? (
                        <Link href={`/heritage/${p.slug}`} className="hover:underline">
                          {p.name}
                        </Link>
                      ) : (
                        p.name
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {visit && (
              <section aria-labelledby="where-h">
                <h2 id="where-h" className="label-caps mb-2 opacity-70">
                  Where to see it
                </h2>
                <p className="text-sm">
                  {[visit.holder, visit.room, visit.hours].filter(Boolean).join(" · ")}
                </p>
                {visit.directions && <p className="text-sm opacity-80">{visit.directions}</p>}
              </section>
            )}
          </div>
        )}

        {record.themes.length > 0 && (
          <ul className="mt-5 flex flex-wrap gap-2" aria-label="Themes">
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
