'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Fragment, forwardRef } from 'react';

import type { Chapter, Mention, Segment } from '@/lib/stories/api';
import { cn } from '@/lib/utils';

interface Props {
  chapters: Chapter[];
  current: { chapter: number; sentence: number };
  /** The chapter currently being told, still arriving. */
  pending: number | null;
  onThread: (m: Mention, segment: Segment) => void;
  onCite: (segment: Segment) => void;
  onSeek: (chapterIndex: number, sentence: number) => void;
  headingRef: React.Ref<HTMLHeadingElement>;
}

function renderText(seg: Segment, onThread: Props['onThread']) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  [...seg.mentions]
    .sort((a, b) => a.start - b.start)
    .forEach((m, i) => {
      parts.push(<Fragment key={`t${i}`}>{seg.text.slice(at, m.start)}</Fragment>);
      parts.push(
        <button
          key={`m${i}`}
          type="button"
          onClick={() => onThread(m, seg)}
          className="border border-border px-1 text-foreground underline decoration-primary decoration-1 underline-offset-[3px] hover:border-primary hover:text-primary"
        >
          {seg.text.slice(m.start, m.end)}
        </button>,
      );
      at = m.end;
    });
  parts.push(<Fragment key="tail">{seg.text.slice(at)}</Fragment>);
  return parts;
}

/** "Tell me about <name>" for each distinct entity a chapter mentions. */
export function chapterMentions(chapter: Chapter): { mention: Mention; segment: Segment }[] {
  const seen = new Set<string>();
  const out: { mention: Mention; segment: Segment }[] = [];
  for (const segment of chapter.segments) {
    for (const mention of segment.mentions) {
      if (seen.has(mention.ref)) continue;
      seen.add(mention.ref);
      out.push({ mention, segment });
    }
  }
  return out;
}

function ChapterChips({ chapter, onThread, label, ask }: { chapter: Chapter; onThread: Props['onThread']; label: string; ask: (name: string) => string }) {
  const items = chapterMentions(chapter);
  if (items.length === 0) return null;
  return (
    <ul aria-label={label} className="mt-3 flex flex-wrap gap-2">
      {items.map(({ mention, segment }) => (
        <li key={mention.ref}>
          <button type="button" onClick={() => onThread(mention, segment)} className="border border-border px-3 py-1 text-sm hover:border-primary hover:text-primary">
            {ask(mention.label)}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The transcript is the canonical content: audio is an enhancement. */
export const StoryTranscript = forwardRef<HTMLDivElement, Omit<Props, 'headingRef'> & { headingRef: React.Ref<HTMLHeadingElement> }>(
  function StoryTranscript({ chapters, current, pending, onThread, onCite, onSeek, headingRef }, ref) {
    const t = useTranslations('storyMode.player');
    return (
      <div ref={ref} className="space-y-8">
        {chapters.map((c, ci) => (
          <section key={c.order} aria-labelledby={`ch-${c.order}`} className={cn(ci > current.chapter && 'opacity-60')}>
            <h3
              id={`ch-${c.order}`}
              ref={ci === current.chapter ? headingRef : undefined}
              tabIndex={-1}
              className="font-serif text-xl font-semibold outline-none"
            >
              <span className="label-caps mr-2 text-muted-foreground">{t('chapterN', { n: c.order })}</span>
              {c.title}
            </h3>
            <p className="mb-2 text-xs text-muted-foreground">
              {c.narrator === 'template' ? t('toldTemplate') : c.narrator === 'local' ? t('toldLocal') : t('toldModel', { model: c.model || c.narrator })}
            </p>
            <p className="space-x-1 text-lg leading-relaxed">
              {c.segments.map((s, si) => {
                const active = ci === current.chapter && si === current.sentence;
                return (
                  <span
                    key={si}
                    data-active={active || undefined}
                    className={cn(active && 'bg-accent', s.tone === 'gap' && 'italic text-muted-foreground')}
                  >
                    <button type="button" onClick={() => onSeek(ci, si)} className="sr-only" aria-label={t('playFromHere')}>
                      {t('playFromHere')}
                    </button>
                    {renderText(s, onThread)}
                    {s.tone === 'likely' || s.tone === 'uncertain' || s.tone === 'speculative' ? (
                      <span className="label-caps ml-1 border border-border px-1 text-muted-foreground">{t(`tone.${s.tone}`)}</span>
                    ) : null}
                    {s.tone === 'gap' ? (
                      <>
                        {' '}
                        <Link href="/contribute" className="text-sm underline decoration-primary underline-offset-[3px]">
                          {t('addSource')}
                        </Link>
                      </>
                    ) : s.facts.length > 0 ? (
                      <button type="button" onClick={() => onCite(s)} aria-label={t('showSources')} className="align-super text-xs font-semibold text-primary">
                        [{s.facts.length}]
                      </button>
                    ) : null}
                  </span>
                );
              })}
            </p>
            {c.question && (
              <p className="mt-3 border-l-2 border-primary pl-3 font-serif text-lg italic text-muted-foreground">{c.question}</p>
            )}
            <ChapterChips chapter={c} onThread={onThread} label={t('threadsHere')} ask={(name) => t('tellMeAbout', { name })} />
          </section>
        ))}
        {pending !== null && (
          <p role="status" className="text-muted-foreground">
            {t('tellingChapter', { n: pending })}
          </p>
        )}
      </div>
    );
  },
);
