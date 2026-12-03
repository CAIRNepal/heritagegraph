import Link from "next/link";
import { Poster } from "@/components/imdb/Poster";
import { RatingBadge } from "@/components/imdb/RatingBadge";
import { CATEGORY_LABEL, relatedOf, topRated, type HeritageEntity } from "@/data/heritage-dummy";

interface SectionProps {
  id: string;
  title: string;
  aside?: string;
  children: React.ReactNode;
}

function Section({ id, title, aside, children }: SectionProps) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <div className="flex items-baseline gap-3 border-l-4 border-accent pl-3">
        <h2 id={id} className="text-2xl">
          {title}
        </h2>
        {aside && <span className="text-sm text-muted-foreground">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

interface TitlePageProps {
  entity: HeritageEntity;
}

export function TitlePage({ entity }: TitlePageProps) {
  const related = relatedOf(entity);
  const picks = topRated(5)
    .filter((e) => e.slug !== entity.slug)
    .slice(0, 4);

  return (
    <article>
      {/* Hero */}
      <header className="bg-tertiary text-primary-foreground">
        <div className="mx-auto max-w-7xl px-5 py-8 md:px-8">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div>
              <h1 className="text-4xl md:text-5xl">{entity.name}</h1>
              <p lang="ne" className="mt-1 text-lg opacity-80">
                {entity.nameNe}
              </p>
              <p className="mt-3 flex flex-wrap gap-x-3 text-sm opacity-80">
                <span>{CATEGORY_LABEL[entity.category]}</span>
                <span>· {entity.period}</span>
                <span>· {entity.location}</span>
              </p>
            </div>
            <div className="flex gap-6 text-center">
              <div>
                <p className="label-caps opacity-70">Community rating</p>
                <RatingBadge rating={entity.rating} count={entity.ratingCount} />
              </div>
              <div>
                <p className="label-caps opacity-70">Rank</p>
                <p className="text-lg font-semibold">#{entity.rank}</p>
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-2 md:grid-cols-[200px_1fr_220px]">
            <Poster name={entity.name} className="hidden aspect-[2/3] md:flex" />
            <Poster
              name={entity.name}
              caption={entity.gallery[0]?.caption}
              className="aspect-video md:aspect-auto md:min-h-72"
            />
            <div className="grid grid-cols-2 gap-2 md:grid-cols-1">
              <div className="flex flex-col items-center justify-center border border-white/20 p-4 text-center">
                <span className="text-2xl font-semibold">{entity.gallery.length}</span>
                <span className="label-caps opacity-70">Photos</span>
              </div>
              <div className="flex flex-col items-center justify-center border border-white/20 p-4 text-center">
                <span className="text-2xl font-semibold">{entity.credits.length}</span>
                <span className="label-caps opacity-70">Connections</span>
              </div>
            </div>
          </div>

          <ul className="mt-5 flex flex-wrap gap-2" aria-label="Tags">
            {entity.tags.map((t) => (
              <li key={t} className="border border-white/40 px-3 py-1 text-sm">
                {t}
              </li>
            ))}
          </ul>
          <p className="mt-4 max-w-3xl font-serif text-lg opacity-90">{entity.summary}</p>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-10 md:px-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-12">
          {entity.timeline.length > 0 && (
            <Section id="timeline-h" title="Timeline" aside={`${entity.timeline.length} entries`}>
              <ol className="grid gap-px border bg-border sm:grid-cols-3">
                {entity.timeline.map((t) => (
                  <li key={t.title} className="bg-background p-4">
                    <span className="label-caps text-accent">{t.label}</span>
                    <p className="mt-1 font-serif text-lg">{t.title}</p>
                    <p className="text-xs text-muted-foreground">{t.date}</p>
                    <p className="mt-2 text-sm text-muted-foreground">{t.summary}</p>
                  </li>
                ))}
              </ol>
            </Section>
          )}

          <Section id="photos-h" title="Photos" aside={String(entity.gallery.length)}>
            <ul className="flex snap-x gap-3 overflow-x-auto pb-2">
              {entity.gallery.map((g) => (
                <li key={g.caption} className="w-64 shrink-0 snap-start">
                  <Poster name={entity.name} caption={g.caption} className="aspect-video w-full" />
                  <p className="mt-1 text-xs text-muted-foreground">{g.credit}</p>
                </li>
              ))}
            </ul>
          </Section>

          <Section id="cast-h" title="Top connections" aside="People, deities, guthis, rituals">
            <ul className="grid gap-4 sm:grid-cols-2">
              {entity.credits.map((c) => {
                const body = (
                  <>
                    <Poster
                      name={c.name}
                      className="size-16 shrink-0 [border-radius:9999px]"
                    />
                    <span className="min-w-0">
                      <span className="block font-serif text-lg leading-5 group-hover:text-accent">
                        {c.name}
                      </span>
                      <span className="block text-sm text-muted-foreground">{c.role}</span>
                      <span className="label-caps text-outline">{CATEGORY_LABEL[c.category]}</span>
                    </span>
                  </>
                );
                return (
                  <li key={c.name}>
                    {c.slug ? (
                      <Link href={`/heritage/${c.slug}`} className="group flex items-center gap-4">
                        {body}
                      </Link>
                    ) : (
                      <div className="group flex items-center gap-4">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </Section>

          {entity.reviews.length > 0 && (
            <Section
              id="reviews-h"
              title="Featured contributor notes"
              aside={`${entity.ratingCount.toLocaleString()} ratings`}
            >
              <ul className="space-y-4">
                {entity.reviews.map((r) => (
                  <li key={r.title} className="border bg-surface-low p-5">
                    <RatingBadge rating={r.score} />
                    <h3 className="mt-1 font-serif text-xl">{r.title}</h3>
                    <p className="mt-2 text-sm text-muted-foreground">{r.body}</p>
                    <p className="mt-3 text-xs text-outline">
                      {r.author} · {r.date}
                    </p>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {related.length > 0 && (
            <Section id="more-h" title="More like this">
              <ul className="flex snap-x gap-4 overflow-x-auto pb-2">
                {related.map((e) => (
                  <li key={e.slug} className="w-40 shrink-0 snap-start border bg-surface-low">
                    <Link href={`/heritage/${e.slug}`} className="group block">
                      <Poster name={e.name} className="aspect-[2/3] w-full" />
                      <div className="space-y-1 p-3">
                        <RatingBadge rating={e.rating} />
                        <p className="line-clamp-2 font-serif leading-5 group-hover:text-accent">
                          {e.name}
                        </p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section id="story-h" title="Storyline">
            <div className="space-y-4 font-serif text-lg">
              {entity.storyline.map((p) => (
                <p key={p.slice(0, 24)} className="max-w-[65ch]">
                  {p}
                </p>
              ))}
            </div>
          </Section>

          {entity.trivia.length > 0 && (
            <Section id="trivia-h" title="Did you know">
              <dl className="space-y-3">
                {entity.trivia.map((t) => (
                  <div key={t.label} className="border-b pb-3">
                    <dt className="label-caps text-muted-foreground">{t.label}</dt>
                    <dd className="mt-1 text-sm">{t.text}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}

          <Section id="details-h" title="Details">
            <dl className="divide-y border">
              {entity.details.map((d) => (
                <div key={d.label} className="grid grid-cols-[10rem_1fr] gap-4 p-3 text-sm">
                  <dt className="label-caps text-muted-foreground">{d.label}</dt>
                  <dd>{d.value}</dd>
                </div>
              ))}
              <div className="grid grid-cols-[10rem_1fr] gap-4 p-3 text-sm">
                <dt className="label-caps text-muted-foreground">Sources</dt>
                <dd>{entity.sources.join(" · ")}</dd>
              </div>
            </dl>
          </Section>
        </div>

        <aside className="space-y-8" aria-label="Sidebar">
          <div className="space-y-3">
            <Link
              href="/explore"
              className="block bg-primary px-4 py-3 text-center text-sm text-primary-foreground hover:bg-primary-container"
            >
              Contribute to this record
            </Link>
            <Link
              href="/explore"
              className="block border px-4 py-3 text-center text-sm hover:bg-surface-low"
            >
              Add to my collection
            </Link>
          </div>
          <section aria-labelledby="picks-h">
            <h2 id="picks-h" className="mb-3 border-l-4 border-accent pl-3 text-xl">
              More to explore
            </h2>
            <ul className="space-y-3">
              {picks.map((e) => (
                <li key={e.slug}>
                  <Link href={`/heritage/${e.slug}`} className="group flex gap-3">
                    <Poster name={e.name} className="h-20 w-14 shrink-0" />
                    <span>
                      <RatingBadge rating={e.rating} />
                      <span className="block font-serif leading-5 group-hover:text-accent">
                        {e.name}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {CATEGORY_LABEL[e.category]}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </article>
  );
}
