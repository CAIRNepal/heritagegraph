import Link from "next/link";

import { Poster } from "@/components/imdb/Poster";
import { contributeHref } from "@/lib/contribute-links";
import type { HeritageRecord, RecordCard } from "@/lib/heritage-record";
import { type LayoutSection, type SectionKey } from "@/lib/page-layout";

import { Catalogue } from "./Catalogue";
import { Reflections } from "./Reflections";
import { Connections } from "./Connections";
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
}

export function ContextSection({ section, record }: ContextSectionProps) {
  const frame = (children: React.ReactNode, aside?: string) => (
    <SectionFrame id={section.id} title={section.title} aside={aside}>
      {children}
    </SectionFrame>
  );

  switch (section.key) {
    case "stories":
      return frame(<Reflections reflections={record.reflections} />);
    case "related":
      return frame(<Connections relations={record.relations} />);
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
                Visit the exhibition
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
      return frame(<Catalogue rows={record.catalogue} />);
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
    <SectionFrame id="also-explored" title="More to explore">
      <ul className="grid gap-3 sm:grid-cols-3">
        {picks.slice(0, 3).map((r) => (
          <li key={r.slug}>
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
    { label: "Suggest an edit", intent: "edit" },
    { label: "Add a source", intent: "sources" },
    { label: "Report an issue", intent: "report" },
  ] as const;
  return (
    <SectionFrame id="improve" title="Help improve this record">
      <p className="text-sm text-muted-foreground">
        Know something about {name} that is missing or wrong?
      </p>
      <ul className="flex flex-wrap gap-3">
        {actions.map(({ label, intent }) => (
          <li key={label}>
            <a
              href={contributeHref(recordRef, intent)}
              className="inline-block border px-4 py-2 text-sm hover:underline"
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </SectionFrame>
  );
}
