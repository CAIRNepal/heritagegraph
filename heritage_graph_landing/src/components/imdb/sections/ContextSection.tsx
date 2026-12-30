import Link from "next/link";

import { LayoutText } from "@/components/LayoutText";
import { RecordNarrative } from "@/components/RecordNarrative";
import { T } from "@/components/T";

import { Poster } from "@/components/imdb/Poster";
import { contributeHref } from "@/lib/contribute-links";
import { cn } from "@/lib/utils";
import type { HeritageRecord, RecordCard } from "@/lib/heritage-record";
import { type LayoutSection, type SectionKey } from "@/lib/page-layout";
import type { RelatedRecord } from "@/lib/record-source";

import { Catalogue } from "./Catalogue";
import { Reflections } from "./Reflections";
import { Connections, ordered } from "./Connections";
import { NeighbourhoodGraph } from "./NeighbourhoodGraph";
import { KeywordList } from "./KeywordList";
import { QuickFacts } from "./QuickFacts";
import { SectionFrame } from "./SectionFrame";
import { SensitivityNotes } from "./SensitivityNotes";

/** Sections rendered by this module (context and catalogue half of the record page). */
export const CONTEXT_SECTION_KEYS: ReadonlySet<SectionKey> = new Set<SectionKey>([
  "stories",
  "related",
  "themes",
  "history",
  "sensitivity",
  "did-you-know",
  "exhibition",
  "faq",
  "catalogue",
  "conservation",
  "news",
]);

interface ContextSectionProps {
  section: LayoutSection;
  record: HeritageRecord;
  /** Records sharing something with this one: the graph's hop beyond. */
  related?: RelatedRecord[];
}

export function ContextSection({ section, record, related = [] }: ContextSectionProps) {
  const frame = (children: React.ReactNode, aside?: string) => (
    <SectionFrame id={section.id} title={<LayoutText text={section.title} />} aside={aside}>
      {children}
    </SectionFrame>
  );

  switch (section.key) {
    case "stories":
      return frame(<Reflections reflections={record.reflections} />);
    case "related":
      return frame(
        <>
          <NeighbourhoodGraph
            name={record.name}
            relations={ordered(record.relations, record.category)}
            groups={record.relationGroups}
            related={related}
          />
          <Connections relations={record.relations} groups={record.relationGroups} recordId={record.slug} category={record.category} />
        </>,
      );
    case "themes":
      return frame(
        <ul className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
          {record.themes.map((t) => (
            <li key={`${t.kind}-${t.label}`}>
              <Link
                href={`/explore?q=${encodeURIComponent(t.label)}`}
                className="group block border bg-surface-low"
              >
                <Poster name={t.label} className="aspect-video w-full" />
                <p className="p-3 text-sm group-hover:underline">
                  <span className="label-caps block text-muted-foreground">{t.kind}</span>
                  {t.label}
                </p>
              </Link>
            </li>
          ))}
        </ul>,
      );
    case "history":
      return frame(
        <>
          <div className="space-y-4 font-sans text-lg">
            {record.essay && <RecordNarrative narrative={record.narrative} part="more" className="max-w-[65ch]" />}
          </div>
          <p className="text-xs text-muted-foreground">{record.essay?.source}</p>
          <KeywordList keywords={record.essay?.keywords ?? []} />
        </>,
      );
    case "sensitivity":
      return frame(<SensitivityNotes notes={record.sensitivity} />);
    case "did-you-know":
      return frame(
        <dl className="space-y-3">
          {record.didYouKnow.map((d) => (
            <div key={d.text} className="border-b pb-3">
              <dt className="label-caps text-muted-foreground">{d.kind}</dt>
              <dd className="mt-1 text-sm">{d.text}</dd>
            </div>
          ))}
        </dl>,
      );
    case "exhibition":
      return record.exhibition
        ? frame(
            <div className="border bg-hero p-6 text-hero-foreground">
              <p className="font-serif text-2xl">{record.exhibition.title}</p>
              <p className="mt-2 text-sm opacity-80">{record.exhibition.blurb}</p>
              <Link href={record.exhibition.href} className="mt-4 inline-block underline">
                <T k="recordSections.context.visitExhibition" />
              </Link>
            </div>,
          )
        : null;
    case "faq":
      return frame(
        <div className="divide-y border">
          {record.faq.map((f) => (
            <details key={f.question} className="p-4">
              <summary className="cursor-pointer font-serif text-lg">{f.question}</summary>
              <p className="mt-2 text-sm text-muted-foreground">{f.answer}</p>
            </details>
          ))}
        </div>,
      );
    case "catalogue":
      return frame(record.item ? <QuickFacts facts={record.item.facts} /> : <Catalogue rows={record.catalogue} />);
    case "conservation":
      return frame(
        <>
          {record.conservation?.summary && (
            <p className="text-sm text-muted-foreground">{record.conservation.summary}</p>
          )}
          <Catalogue rows={record.conservation?.data ?? []} />
        </>,
      );
    case "news":
      return frame(
        <ul className="divide-y border">
          {record.news.map((n) => (
            <li key={n.url} className="p-3 text-sm">
              <a href={n.url} rel="noopener noreferrer" className="font-serif text-lg hover:underline">
                {n.title}
              </a>
              <span className="ml-2 text-xs text-muted-foreground">{n.source}</span>
            </li>
          ))}
        </ul>,
      );
    default:
      return null;
  }
}

interface VisitorsAlsoExploredProps {
  picks: RecordCard[];
}

export function VisitorsAlsoExplored({ picks }: VisitorsAlsoExploredProps) {
  if (picks.length === 0) return null;
  return (
    <SectionFrame id="also-explored" title={<T k="recordSections.context.moreToExplore" />}>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {picks.slice(0, 3).map((r) => (
          <li
            key={r.slug}
            className={cn(
              "min-w-0 [overflow-wrap:anywhere]",
              // A long title has room for one line in this short tile; it is given in full below.
              r.name.length > 30 && "[&_[data-slot=name-tile-name]]:!line-clamp-1",
            )}
          >
            <Link href={`/heritage/${r.slug}`} className="group block border bg-surface-low">
              <Poster name={r.name} image={r.image} category={r.category} className="aspect-video w-full" />
              <p className="p-3 font-serif leading-5 group-hover:underline">{r.name}</p>
              <p className="px-3 pb-3 text-xs text-muted-foreground">{r.type}</p>
            </Link>
          </li>
        ))}
      </ul>
    </SectionFrame>
  );
}

interface HelpImproveProps {
  name: string;
  /** The record's own `hg-<kind>-<pk>` reference; links open this record in the app. */
  recordRef?: string;
}

/** Always shown: contributing happens in the main app, on this record's own form. */
export function HelpImprove({ name, recordRef }: HelpImproveProps) {
  const actions = [
    { labelKey: "recordSections.improve.edit", intent: "edit" },
    { labelKey: "recordSections.improve.sources", intent: "sources" },
    { labelKey: "recordSections.improve.report", intent: "report" },
  ] as const;
  return (
    <SectionFrame id="improve" title={<T k="recordSections.improve.title" />}>
      <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
        <T k="recordSections.improve.prompt" values={{ name }} />
      </p>
      <ul className="flex flex-wrap gap-3">
        {actions.map(({ labelKey, intent }) => (
          <li key={labelKey}>
            <a
              href={contributeHref(recordRef, intent)}
              className="inline-block border px-4 py-2 text-sm hover:underline"
            >
              <T k={labelKey} />
            </a>
          </li>
        ))}
      </ul>
    </SectionFrame>
  );
}
