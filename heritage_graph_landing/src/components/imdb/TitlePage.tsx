import Link from "next/link";
import { DocumentariesSection } from "@/components/imdb/sections/DocumentariesSection";
import { GallerySection } from "@/components/imdb/sections/GallerySection";
import { PeopleSection } from "@/components/imdb/sections/PeopleSection";
import { RecognitionStrip } from "@/components/imdb/sections/RecognitionStrip";
import { SourcesSection } from "@/components/imdb/sections/SourcesSection";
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
import { SectionFrame as Frame } from "@/components/imdb/sections/SectionFrame";
import { WhereSection } from "@/components/imdb/sections/WhereSection";
import type { HeritageRecord, RecordCard, RecordVersion } from "@/lib/heritage-record";
import { RecordSidebar } from "@/components/imdb/RecordSidebar";
import { buildPageLayout, type LayoutSection } from "@/lib/page-layout";
import { placeOf } from "@/lib/record-insights";

interface SectionFrameProps {
  section: LayoutSection;
  aside?: string;
  children: React.ReactNode;
}

function SectionFrame({ section, aside, children }: SectionFrameProps) {
  return (
    <Frame id={section.id} title={section.title} aside={aside}>
      {children}
    </Frame>
  );
}

interface RowsProps {
  rows: { label: string; value: string }[];
}

function Rows({ rows }: RowsProps) {
  return (
    <dl className="divide-y border">
      {rows.map((d) => (
        <div key={d.label} className="grid grid-cols-1 gap-1 p-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="label-caps text-muted-foreground">{d.label}</dt>
          <dd className="min-w-0 break-words">{d.value}</dd>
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
          <p className="max-w-[65ch] font-sans text-lg">{record.summary}</p>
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
    case "sources":
      return (
        <SectionFrame section={section}>
          <SourcesSection record={record} />
        </SectionFrame>
      );
    case "people":
      return (
        <SectionFrame section={section}>
          <PeopleSection people={record.people} />
        </SectionFrame>
      );
    default:
      return <ContextSection section={section} record={record} />;
  }
}

interface TitlePageProps {
  record: HeritageRecord;
  picks: RecordCard[];
  /** Other records for the same place, for "Where it is". */
  nearby?: RecordCard[];
  /** Published versions, newest first. */
  versions?: RecordVersion[];
}

export function TitlePage({ record, picks, nearby = [], versions = [] }: TitlePageProps) {
  const layout = buildPageLayout(record);
  const hasWhere = Boolean(record.coordinates || placeOf(record));
  // "Where it is" follows the overview (when there is one) and leads otherwise.
  const lead = layout.sections[0]?.key === "overview" ? 1 : 0;
  const anchors = hasWhere
    ? [...layout.anchors.slice(0, lead), { id: "where", label: "Where" }, ...layout.anchors.slice(lead)]
    : layout.anchors;
  const first = layout.sections.slice(0, lead);
  const rest = layout.sections.slice(lead);

  return (
    <article>
      <RecordHero record={record} layout={layout} versions={versions} />
      {anchors.length > 0 && <SubNav anchors={anchors} />}

      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-12 px-5 py-12 md:px-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-16">
        <div className="space-y-14">
          {first.map((s) => (
            <SectionBody key={s.key} section={s} record={record} />
          ))}
          <WhereSection record={record} nearby={nearby} />
          {rest.map((s) => (
            <SectionBody key={s.key} section={s} record={record} />
          ))}

          <VisitorsAlsoExplored picks={picks} />
          <HelpImprove name={record.name} recordRef={record.ref} />
        </div>

        <RecordSidebar record={record} />
      </div>
    </article>
  );
}
