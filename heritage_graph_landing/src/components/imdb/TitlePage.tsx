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
