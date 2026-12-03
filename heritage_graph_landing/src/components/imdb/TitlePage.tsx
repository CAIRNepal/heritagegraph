import Link from "next/link";
import { Poster } from "@/components/imdb/Poster";
import { RecordHero } from "@/components/imdb/RecordHero";
import { SubNav } from "@/components/imdb/SubNav";
import {
  ContextSection,
  HelpImprove,
  VisitorsAlsoExplored,
} from "@/components/imdb/sections/ContextSection";
import type { HeritageRecord } from "@/lib/heritage-record";
import { RecordSidebar } from "@/components/imdb/RecordSidebar";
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
  related: HeritageRecord[];
}

function SectionBody({ section, record, related }: SectionBodyProps) {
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
    default:
      return <ContextSection section={section} record={record} related={related} />;
  }
}

interface TitlePageProps {
  record: HeritageRecord;
  related: HeritageRecord[];
  picks: HeritageRecord[];
}

export function TitlePage({ record, related, picks }: TitlePageProps) {
  const layout = buildPageLayout(record);

  return (
    <article>
      <RecordHero record={record} layout={layout} />
      <SubNav anchors={layout.anchors} />

      <div className="mx-auto grid max-w-7xl gap-12 px-5 py-10 md:px-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-12">
          {layout.sections.map((s) => (
            <SectionBody key={s.key} section={s} record={record} related={related} />
          ))}

          <VisitorsAlsoExplored picks={picks} />
          <HelpImprove name={record.name} />
        </div>

        <RecordSidebar record={record} picks={picks} />
      </div>
    </article>
  );
}
