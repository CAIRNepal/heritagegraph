import Link from "next/link";

import { Poster } from "@/components/imdb/Poster";
import { APP_URL } from "@/lib/config";
import type { HeritageRecord } from "@/lib/heritage-record";
import { CATEGORY_LABEL, type LayoutSection, type SectionKey } from "@/lib/page-layout";

import { Catalogue } from "./Catalogue";
import { Reflections } from "./Reflections";
import { RelatedCarousel } from "./RelatedCarousel";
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
  related: HeritageRecord[];
}

export function ContextSection({ section, record, related }: ContextSectionProps) {
  const frame = (children: React.ReactNode, aside?: string) => (
    <SectionFrame id={section.id} title={section.title} aside={aside}>
      {children}
    </SectionFrame>
  );

  switch (section.key) {
    case "stories":
      return frame(<Reflections reflections={record.reflections} />);
    case "related":
      return related.length > 0 ? frame(<RelatedCarousel items={related} />) : null;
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
                <p className="p-3 text-sm group-hover:text-accent">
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
            <div className="border bg-tertiary p-6 text-primary-foreground">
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
      return frame(<Catalogue rows={record.catalogue} sources={record.sources} />);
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
              <a href={n.url} rel="noopener noreferrer" className="font-serif text-lg hover:text-accent">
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
  picks: HeritageRecord[];
}

export function VisitorsAlsoExplored({ picks }: VisitorsAlsoExploredProps) {
  if (picks.length === 0) return null;
  return (
    <SectionFrame id="also-explored" title="Visitors also explored">
      <ul className="grid gap-3 sm:grid-cols-3">
        {picks.slice(0, 3).map((r) => (
          <li key={r.slug}>
            <Link href={`/heritage/${r.slug}`} className="group block border bg-surface-low">
              <Poster name={r.name} className="aspect-video w-full" />
              <p className="p-3 font-serif leading-5 group-hover:text-accent">{r.name}</p>
              <p className="px-3 pb-3 text-xs text-muted-foreground">{CATEGORY_LABEL[r.category]}</p>
            </Link>
          </li>
        ))}
      </ul>
    </SectionFrame>
  );
}

interface HelpImproveProps {
  name: string;
}

/** Always shown: contributing happens in the main app. */
export function HelpImprove({ name }: HelpImproveProps) {
  const actions = ["Suggest an edit", "Add a source", "Report an issue"];
  return (
    <SectionFrame id="improve" title="Help improve this record">
      <p className="text-sm text-muted-foreground">
        Know something about {name} that is missing or wrong?
      </p>
      <ul className="flex flex-wrap gap-3">
        {actions.map((label) => (
          <li key={label}>
            <a
              href={`${APP_URL}/contribute`}
              className="inline-block border px-4 py-2 text-sm hover:text-accent"
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </SectionFrame>
  );
}
