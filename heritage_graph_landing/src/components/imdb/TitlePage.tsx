import Link from "next/link";
import { Poster } from "@/components/imdb/Poster";
import type { HeritageRecord, SensitivitySeverity } from "@/lib/heritage-record";
import { CATEGORY_LABEL, buildPageLayout, type LayoutSection } from "@/lib/page-layout";
import { cn } from "@/lib/utils";

interface SectionFrameProps {
  section: LayoutSection;
  aside?: string;
  children: React.ReactNode;
}

function SectionFrame({ section, aside, children }: SectionFrameProps) {
  return (
    <section id={section.id} aria-labelledby={`${section.id}-h`} className="scroll-mt-24 space-y-4">
      <div className="flex items-baseline gap-3 border-l-4 border-accent pl-3">
        <h2 id={`${section.id}-h`} className="text-2xl">
          {section.title}
        </h2>
        {aside && <span className="text-sm text-muted-foreground">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

const SEVERITY_STYLE: Record<SensitivitySeverity, string> = {
  info: "border-l-border",
  caution: "border-l-accent",
  high: "border-l-error",
};

const SEVERITY_LABEL: Record<SensitivitySeverity, string> = {
  info: "Note",
  caution: "Caution",
  high: "Sensitive",
};

interface RowsProps {
  rows: { label: string; value: string }[];
}

function Rows({ rows }: RowsProps) {
  return (
    <dl className="divide-y border">
      {rows.map((d) => (
        <div key={d.label} className="grid grid-cols-[10rem_1fr] gap-4 p-3 text-sm">
          <dt className="label-caps text-muted-foreground">{d.label}</dt>
          <dd>{d.value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface SectionBodyProps {
  section: LayoutSection;
  record: HeritageRecord;
}

function SectionBody({ section, record }: SectionBodyProps) {
  switch (section.key) {
    case "overview": {
      const visit = record.visit;
      const visitRows = visit
        ? [
            { label: "Held by", value: visit.holder },
            { label: "Where", value: visit.room ?? "" },
            { label: "Hours", value: visit.hours ?? "" },
            { label: "Directions", value: visit.directions ?? "" },
          ].filter((r) => r.value)
        : [];
      return (
        <SectionFrame section={section}>
          <p className="max-w-[65ch] font-serif text-lg">{record.summary}</p>
          {visitRows.length > 0 && <Rows rows={visitRows} />}
        </SectionFrame>
      );
    }
    case "recognition":
      return (
        <SectionFrame section={section}>
          <ul className="flex flex-wrap gap-3">
            {record.significance.map((s) => (
              <li key={s.label} className="border bg-surface-low px-4 py-3">
                <p className="font-serif text-lg">{s.label}</p>
                <p className="text-xs text-muted-foreground">
                  {[s.authority, s.year].filter(Boolean).join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        </SectionFrame>
      );
    case "provenance":
      return (
        <SectionFrame section={section}>
          <div className="space-y-6">
            {record.timeline
              .filter((era) => era.events.length > 0)
              .map((era) => (
                <div key={era.label}>
                  <h3 className="label-caps mb-2 text-accent">{era.label}</h3>
                  <ol className="grid gap-px border bg-border sm:grid-cols-3">
                    {era.events.map((e) => (
                      <li key={e.title} className="bg-background p-4">
                        <p className="font-serif text-lg">{e.title}</p>
                        <p className="text-xs text-muted-foreground">{e.date}</p>
                        <p className="mt-2 text-sm text-muted-foreground">{e.summary}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
          </div>
        </SectionFrame>
      );
    case "gallery":
      return (
        <SectionFrame section={section} aside={String(record.media.length)}>
          <ul className="flex snap-x gap-3 overflow-x-auto pb-2">
            {record.media.map((m) => (
              <li key={m.id} className="w-64 shrink-0 snap-start">
                <Poster
                  name={record.name}
                  caption={m.duration ? `${m.caption} (${m.duration})` : m.caption}
                  alt={m.alt}
                  className="aspect-video w-full"
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  {m.credit} · {m.licence}
                </p>
              </li>
            ))}
          </ul>
        </SectionFrame>
      );
    case "people":
      return (
        <SectionFrame section={section}>
          <ul className="grid gap-4 sm:grid-cols-2">
            {record.people.map((c) => {
              const body = (
                <>
                  <Poster name={c.name} className="size-16 shrink-0 [border-radius:9999px]" />
                  <span className="min-w-0">
                    <span className="block font-serif text-lg leading-5 group-hover:text-accent">
                      {c.name}
                    </span>
                    <span className="block text-sm text-muted-foreground">
                      {c.role}
                      {c.dates ? ` · ${c.dates}` : ""}
                    </span>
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
        </SectionFrame>
      );
    case "stories":
      return (
        <SectionFrame section={section}>
          <ul className="space-y-4">
            {record.reflections.map((r) => (
              <li key={r.title} className="border bg-surface-low p-5">
                <h3 className="font-serif text-xl">{r.title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{r.body}</p>
                <p className="mt-3 text-xs text-outline">
                  {r.author} · {r.date}
                </p>
              </li>
            ))}
          </ul>
        </SectionFrame>
      );
    case "history":
      return (
        <SectionFrame section={section}>
          <div className="space-y-4 font-serif text-lg">
            {record.essay?.paragraphs.map((p) => (
              <p key={p.slice(0, 32)} className="max-w-[65ch]">
                {p}
              </p>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{record.essay?.source}</p>
          <ul className="flex flex-wrap gap-2" aria-label="Keywords">
            {record.essay?.keywords.map((k) => (
              <li key={k} className="border px-3 py-1 text-sm">
                {k}
              </li>
            ))}
          </ul>
        </SectionFrame>
      );
    case "sensitivity":
      return (
        <SectionFrame section={section}>
          <div className="space-y-3">
            {record.sensitivity.map((n) => (
              <details
                key={n.title}
                className={cn("border border-l-4 bg-surface-low p-4", SEVERITY_STYLE[n.severity])}
              >
                <summary className="cursor-pointer font-serif text-lg">
                  <span className="label-caps mr-2 text-muted-foreground">
                    {SEVERITY_LABEL[n.severity]}
                  </span>
                  {n.title}
                </summary>
                <p className="mt-2 text-sm text-muted-foreground">{n.body}</p>
              </details>
            ))}
          </div>
        </SectionFrame>
      );
    case "did-you-know":
      return (
        <SectionFrame section={section}>
          <dl className="space-y-3">
            {record.didYouKnow.map((d) => (
              <div key={d.text} className="border-b pb-3">
                <dt className="label-caps text-muted-foreground">{d.kind}</dt>
                <dd className="mt-1 text-sm">{d.text}</dd>
              </div>
            ))}
          </dl>
        </SectionFrame>
      );
    case "faq":
      return (
        <SectionFrame section={section}>
          <div className="divide-y border">
            {record.faq.map((f) => (
              <details key={f.question} className="p-4">
                <summary className="cursor-pointer font-serif text-lg">{f.question}</summary>
                <p className="mt-2 text-sm text-muted-foreground">{f.answer}</p>
              </details>
            ))}
          </div>
        </SectionFrame>
      );
    case "catalogue":
      return (
        <SectionFrame section={section}>
          <Rows
            rows={[
              ...record.catalogue,
              ...(record.sources.length > 0
                ? [{ label: "Sources", value: record.sources.join(" · ") }]
                : []),
            ]}
          />
        </SectionFrame>
      );
    case "conservation":
      return (
        <SectionFrame section={section}>
          {record.conservation?.summary && (
            <p className="text-sm text-muted-foreground">{record.conservation.summary}</p>
          )}
          <Rows rows={record.conservation?.data ?? []} />
        </SectionFrame>
      );
  }
}

interface TitlePageProps {
  record: HeritageRecord;
  related: HeritageRecord[];
  picks: HeritageRecord[];
}

export function TitlePage({ record, related, picks }: TitlePageProps) {
  const layout = buildPageLayout(record);
  const count = (kind: string) => record.media.filter((m) => m.kind === kind).length;
  const tiles = [
    { label: "Images", n: count("image") },
    { label: "Videos", n: count("video") },
    { label: "Audio", n: count("audio") },
    { label: "3D models", n: count("3d") },
  ].filter((t) => t.n > 0);

  return (
    <article>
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
          <h1 className="text-4xl md:text-5xl">{record.name}</h1>
          <p className="mt-1 text-lg opacity-80">
            <span lang="ne">{record.nameNe}</span> ({record.transliteration})
          </p>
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
                    b.kind === "significance" ? "border-accent text-accent" : "border-current",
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

      <nav aria-label="On this page" className="sticky top-0 z-10 border-b bg-background">
        <ul className="mx-auto flex max-w-7xl gap-6 overflow-x-auto px-5 py-3 text-sm md:px-8">
          {layout.anchors.map((a) => (
            <li key={a.id}>
              <a href={`#${a.id}`} className="hover:text-accent">
                {a.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-10 md:px-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-12">
          {layout.sections.map((s) => (
            <SectionBody key={s.key} section={s} record={record} />
          ))}

          {related.length > 0 && (
            <section aria-labelledby="more-h" className="space-y-4">
              <h2 id="more-h" className="border-l-4 border-accent pl-3 text-2xl">
                Related objects
              </h2>
              <ul className="flex snap-x gap-4 overflow-x-auto pb-2">
                {related.map((r) => (
                  <li key={r.slug} className="w-40 shrink-0 snap-start border bg-surface-low">
                    <Link href={`/heritage/${r.slug}`} className="group block">
                      <Poster name={r.name} className="aspect-[2/3] w-full" />
                      <p className="line-clamp-2 p-3 font-serif leading-5 group-hover:text-accent">
                        {r.name}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="space-y-8" aria-label="Sidebar">
          <Link
            href="/explore"
            className="block bg-primary px-4 py-3 text-center text-sm text-primary-foreground hover:bg-primary-container"
          >
            Contribute to this record
          </Link>
          {picks.length > 0 && (
            <section aria-labelledby="picks-h">
              <h2 id="picks-h" className="mb-3 border-l-4 border-accent pl-3 text-xl">
                More to explore
              </h2>
              <ul className="space-y-3">
                {picks.map((r) => (
                  <li key={r.slug}>
                    <Link href={`/heritage/${r.slug}`} className="group flex gap-3">
                      <Poster name={r.name} className="h-20 w-14 shrink-0" />
                      <span>
                        <span className="block font-serif leading-5 group-hover:text-accent">
                          {r.name}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {CATEGORY_LABEL[r.category]}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </article>
  );
}
