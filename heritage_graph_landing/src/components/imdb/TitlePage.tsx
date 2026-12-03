import Link from "next/link";
import { Poster } from "@/components/imdb/Poster";
import { DocumentariesSection } from "@/components/imdb/sections/DocumentariesSection";
import { GallerySection } from "@/components/imdb/sections/GallerySection";
import { PeopleSection } from "@/components/imdb/sections/PeopleSection";
import { RecognitionStrip } from "@/components/imdb/sections/RecognitionStrip";
import { ThenAndNow } from "@/components/imdb/sections/ThenAndNow";
import { TimelineSection } from "@/components/imdb/sections/TimelineSection";
import { ViewerPlaceholders } from "@/components/imdb/sections/ViewerPlaceholders";
import { RecordHero } from "@/components/imdb/RecordHero";
import { SubNav } from "@/components/imdb/SubNav";
import { RecordSidebar } from "@/components/imdb/RecordSidebar";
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
          <RecognitionStrip items={record.significance} />
        </SectionFrame>
      );
    case "provenance":
      return (
        <SectionFrame section={section}>
          <TimelineSection eras={record.timeline} />
        </SectionFrame>
      );
    case "gallery": {
      const images = record.media.filter((m) => m.kind === "image");
      return (
        <SectionFrame section={section} aside={String(images.length)}>
          <GallerySection items={images} name={record.name} />
        </SectionFrame>
      );
    }
    case "documentaries":
      return (
        <SectionFrame section={section}>
          <DocumentariesSection
            items={record.media.filter((m) => m.kind === "video" || m.kind === "audio")}
            name={record.name}
          />
        </SectionFrame>
      );
    case "viewers":
      return (
        <SectionFrame section={section}>
          <ViewerPlaceholders models={record.media.filter((m) => m.kind === "3d")} />
        </SectionFrame>
      );
    case "then-and-now":
      return (
        <SectionFrame section={section}>
          {record.thenAndNow && <ThenAndNow data={record.thenAndNow} name={record.name} />}
        </SectionFrame>
      );
    case "people":
      return (
        <SectionFrame section={section}>
          <PeopleSection people={record.people} />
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

  return (
    <article>
      <RecordHero record={record} layout={layout} />
      <SubNav anchors={layout.anchors} />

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

        <RecordSidebar record={record} picks={picks} />
      </div>
    </article>
  );
}
