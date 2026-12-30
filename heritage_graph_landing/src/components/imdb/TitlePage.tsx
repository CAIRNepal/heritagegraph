import Link from "next/link";
import { RecordNarrative } from "@/components/RecordNarrative";
import { DocumentariesSection } from "@/components/imdb/sections/DocumentariesSection";
import { GallerySection } from "@/components/imdb/sections/GallerySection";
import { PeopleSection } from "@/components/imdb/sections/PeopleSection";
import { RecognitionStrip } from "@/components/imdb/sections/RecognitionStrip";
import { SourcesSection } from "@/components/imdb/sections/SourcesSection";
import { ThenAndNow } from "@/components/imdb/sections/ThenAndNow";
import { TimelineSection } from "@/components/imdb/sections/TimelineSection";
import { ViewerPlaceholders } from "@/components/imdb/sections/ViewerPlaceholders";
import { ExploreFromRecord, type RelatedSearch } from "@/components/imdb/ExploreFromRecord";
import { RecordHero } from "@/components/imdb/RecordHero";
import { SubNav } from "@/components/imdb/SubNav";
import {
  ContextSection,
  HelpImprove,
  VisitorsAlsoExplored,
} from "@/components/imdb/sections/ContextSection";
import { RelatedBecause } from "@/components/imdb/sections/RelatedBecause";
import { SectionFrame } from "@/components/imdb/RecordSectionFrame";
import { T } from "@/components/T";
import { WhereSection } from "@/components/imdb/sections/WhereSection";
import type { HeritageRecord, RecordCard, RecordVersion } from "@/lib/heritage-record";
import { RecordSidebar } from "@/components/imdb/RecordSidebar";
import { buildPageLayout, type LayoutSection } from "@/lib/page-layout";
import { PageLicence } from "@/lib/page-licence";
import type { NearbyRecord, RelatedRecord } from "@/lib/record-source";
import { placeOf } from "@/lib/record-insights";

interface RowsProps {
  rows: { labelKey: string; value: string }[];
}

function Rows({ rows }: RowsProps) {
  return (
    <dl className="divide-y border">
      {rows.map((d) => (
        <div key={d.labelKey} className="grid grid-cols-1 gap-1 p-3 text-sm sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="label-caps text-muted-foreground"><T k={d.labelKey} /></dt>
          <dd className="min-w-0 break-words">{d.value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface SectionBodyProps {
  section: LayoutSection;
  record: HeritageRecord;
  related?: RelatedRecord[];
}

function SectionBody({ section, record, related }: SectionBodyProps) {
  switch (section.key) {
    case "overview": {
      const visit = record.visit;
      const visitRows = visit
        ? [
            { labelKey: "record.titlePage.heldBy", value: visit.holder },
            { labelKey: "record.titlePage.room", value: visit.room ?? "" },
            { labelKey: "record.titlePage.hours", value: visit.hours ?? "" },
            { labelKey: "record.titlePage.directions", value: visit.directions ?? "" },
          ].filter((r) => r.value)
        : [];
      return (
        <SectionFrame section={section}>
          <RecordNarrative narrative={record.narrative} part="lead" className="max-w-[65ch] font-sans text-lg" />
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
      return <ContextSection section={section} record={record} related={related} />;
  }
}

interface TitlePageProps {
  record: HeritageRecord;
  picks: RecordCard[];
  /** Records sharing something with this one; they take the place of the picks. */
  because?: RelatedRecord[];
  /** Other records related to the place this one is in, for "Where it is". */
  nearby?: { place: string; records: NearbyRecord[] };
  /** Published versions, newest first. */
  versions?: RecordVersion[];
  /** The catalog narrowed to this record, for a place, deity, tradition or festival. */
  related?: RelatedSearch;
}

export function TitlePage({ record, picks, because = [], nearby, versions = [], related }: TitlePageProps) {
  const layout = buildPageLayout(record);
  const hasWhere = Boolean(record.coordinates || placeOf(record));
  // Each category decides what comes before "Where it is".
  const first = layout.sections.slice(0, layout.whereIndex);
  const rest = layout.sections.slice(layout.whereIndex);
  const at = layout.anchors.filter((a) => first.some((s) => s.id === a.id)).length;
  const anchors = hasWhere
    ? [...layout.anchors.slice(0, at), { id: "where", label: "Where" }, ...layout.anchors.slice(at)]
    : layout.anchors;

  return (
    <article className={record.item ? "hg-iast" : undefined}>
      {record.licence && <PageLicence name={record.licence.name} url={record.licence.url} />}
      <RecordHero record={record} layout={layout} versions={versions} />
      {anchors.length > 0 && <SubNav anchors={anchors} />}

      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-12 px-5 py-12 md:px-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-16">
        <div className="space-y-14">
          {first.map((s) => (
            <SectionBody key={s.key} section={s} record={record} related={because} />
          ))}
          {related && <ExploreFromRecord record={record} search={related} />}
          <WhereSection record={record} nearby={nearby} />
          {rest.map((s) => (
            <SectionBody key={s.key} section={s} record={record} related={because} />
          ))}

          {because.length > 0 ? <RelatedBecause records={because} /> : <VisitorsAlsoExplored picks={picks} />}
          <HelpImprove name={record.name} recordRef={record.ref} />
        </div>

        <RecordSidebar record={record} />
      </div>
    </article>
  );
}
