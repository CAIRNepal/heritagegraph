import Link from "next/link";
import { notFound } from "next/navigation";
import { ApiError, fetchRecord, fetchRelated, type RelatedResponse } from "@/lib/api";
import { CATEGORIES, exploreHref } from "@/lib/config";
import {
  graphViewUrl,
  isCategoryKey,
  ontologyKey,
  recordFacts,
  recordLabels,
  recordMedia,
  recordName,
  recordNarrative,
} from "@/lib/record";

interface PageProps {
  params: Promise<{ resource: string; id: string }>;
}

export default async function RecordPage({ params }: PageProps) {
  const { resource, id } = await params;
  if (!isCategoryKey(resource)) notFound();
  const category = CATEGORIES.find((c) => c.slug === resource)!;

  let record: Record<string, unknown>;
  try {
    record = await fetchRecord(resource, id);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    return (
      <section className="mx-auto max-w-3xl px-5 py-24 md:px-8">
        <span className="label-caps text-error">Error</span>
        <h1 className="mt-3 text-display">Could not load this record</h1>
        <p className="mt-6 font-serif text-xl text-muted-foreground">
          The archive is not responding right now. Please try again shortly.
        </p>
        <Link
          href={exploreHref(resource)}
          className="mt-8 inline-block border px-4 py-2 text-sm hover:bg-surface-low"
        >
          Back to {category.label}
        </Link>
      </section>
    );
  }

  let related: RelatedResponse | null = null;
  try {
    related = await fetchRelated({ domain: ontologyKey(resource), id });
  } catch {
    related = null; // the panel is optional; the record still renders
  }

  const name = recordName(record);
  const narrative = recordNarrative(record);
  const facts = [...recordFacts(resource, record), ...recordLabels(record)];
  const media = recordMedia(record);
  const groups = related?.groups.filter((g) => g.results.length > 0) ?? [];

  return (
    <article className="mx-auto max-w-7xl px-5 py-12 md:px-8 md:py-16">
      <nav className="text-sm text-muted-foreground" aria-label="Breadcrumb">
        <Link href={exploreHref()} className="hover:text-accent">
          Explore
        </Link>
        <span className="mx-2">/</span>
        <Link href={exploreHref(resource)} className="hover:text-accent">
          {category.label}
        </Link>
      </nav>

      <header className="mt-6">
        <span className="label-caps text-accent">{category.label}</span>
        <h1 className="mt-2 max-w-4xl text-display">{name}</h1>
      </header>

      <div className="mt-10 grid gap-12 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-10">
          {narrative.map((n, i) => (
            <section key={n.label}>
              <h2 className="label-caps text-muted-foreground">{n.label}</h2>
              <p
                className={
                  i === 0
                    ? "mt-2 max-w-[65ch] whitespace-pre-line font-serif text-xl"
                    : "mt-2 max-w-[65ch] whitespace-pre-line font-serif text-lg text-muted-foreground"
                }
              >
                {n.value}
              </p>
            </section>
          ))}

          {media.length > 0 && (
            <section>
              <h2 className="label-caps text-muted-foreground">Media</h2>
              <div className="mt-3 grid gap-6 sm:grid-cols-2">
                {media.map((m) => {
                  const credit = [m.artist, m.license].filter(Boolean).join(" · ");
                  return (
                    <figure key={m.url}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={m.url} alt={name} loading="lazy" className="w-full border" />
                      {credit && (
                        <figcaption className="mt-1 text-xs text-muted-foreground">
                          {m.descriptionUrl ? (
                            <a href={m.descriptionUrl} className="hover:text-accent">
                              {credit}
                            </a>
                          ) : (
                            credit
                          )}
                        </figcaption>
                      )}
                    </figure>
                  );
                })}
              </div>
            </section>
          )}

          {groups.length > 0 && (
            <section aria-label="Related records">
              <h2 className="font-serif text-2xl">Related records</h2>
              <div className="mt-4 space-y-8">
                {groups.map((g) => (
                  <div key={g.domain_key}>
                    <h3 className="label-caps text-muted-foreground">
                      {g.display_type} ({g.count})
                    </h3>
                    <ul className="mt-2 divide-y border">
                      {g.results.map((r) => (
                        <li key={`${r.domain_key}-${r.id}`} className="bg-surface-low p-4">
                          <p className="font-serif text-lg">{r.name}</p>
                          {r.summary && (
                            <p className="mt-1 text-sm text-muted-foreground">{r.summary}</p>
                          )}
                        </li>
                      ))}
                    </ul>
                    {g.has_more && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Showing {g.results.length} of {g.count}.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside className="space-y-8">
          {facts.length > 0 && (
            <dl className="border bg-surface-low p-5">
              {facts.map((f) => (
                <div key={`${f.label}-${f.value}`} className="border-b py-3 last:border-b-0">
                  <dt className="label-caps text-muted-foreground">{f.label}</dt>
                  <dd className="mt-1 text-sm">{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
          <a
            href={graphViewUrl(resource, id)}
            className="inline-block border bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary-container"
          >
            View in graph
          </a>
        </aside>
      </div>
    </article>
  );
}
