'use client';

import { useTranslations } from 'next-intl';

import { STORY_GRAMMAR } from '@/lib/stories/grammar.generated';
import type { Chapter, Story } from '@/lib/stories/api';
import { cn } from '@/lib/utils';

interface Props {
  story: Story;
  chapter: Chapter | null;
  /** Segment being read; the edge it mentions is lit. */
  sentence: number;
  playing: boolean;
  caption: string | null;
}

interface Node {
  ref: string;
  label: string;
  x: number;
  y: number;
}

const W = 440;
const H = 260;

function phraseFor(predicate: string): string {
  const rel = (STORY_GRAMMAR.relations as Record<string, { phrase: string }>)[predicate];
  return rel?.phrase ?? predicate.replace(/_/g, ' ');
}

/**
 * The page moves with the narration: the record image under a slow pan, and the
 * story graph with the edge being told lit. Only the lit edge uses Temple Gold.
 */
export function StoryStage({ story, chapter, sentence, playing, caption }: Props) {
  const t = useTranslations('storyMode.player');
  const subject = { ref: story.subject_ref, label: story.title };

  const facts = (chapter?.segments ?? []).flatMap((s) => s.facts);
  const edges = story.facts.filter((f) => f.o && facts.includes(f.id));
  const others = [...new Map(edges.map((f) => [f.o as string, f.o_label ?? ''])).entries()].slice(0, 6);
  const nodes: Node[] = others.map(([ref, label], i) => {
    const a = (Math.PI * 2 * i) / Math.max(others.length, 1) - Math.PI / 2;
    return { ref, label, x: W / 2 + Math.cos(a) * 160, y: H / 2 + Math.sin(a) * 92 };
  });
  const litRefs = new Set((chapter?.segments[sentence]?.mentions ?? []).map((m) => m.ref));
  const litPredicate = edges.find((f) => litRefs.has(f.o as string));

  return (
    <div className="flex flex-col gap-4">
      <figure className="relative aspect-[16/10] overflow-hidden bg-brand-teal">
        {story.cover ? (
          // eslint-disable-next-line @next/next/no-img-element -- remote Commons images, credited on the record
          <img
            src={story.cover}
            alt={t('coverAlt', { title: story.title })}
            className="size-full object-cover transition-transform duration-[40000ms] ease-linear motion-reduce:transform-none motion-reduce:transition-none"
            style={{ transform: playing ? 'scale(1.08)' : 'scale(1)' }}
          />
        ) : (
          <div className="flex size-full items-end p-4">
            <span className="font-serif text-3xl text-brand-ivory/70">{story.title}</span>
          </div>
        )}
        {caption && (
          <figcaption aria-hidden className="absolute inset-x-0 bottom-0 bg-brand-teal/90 px-4 py-3 text-base text-brand-ivory">
            {caption}
          </figcaption>
        )}
      </figure>

      <div className="border border-border bg-brand-teal p-3 text-brand-ivory">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('graphAlt')} className="h-auto w-full">
          {nodes.map((n) => {
            const lit = litRefs.has(n.ref);
            return (
              <g key={n.ref}>
                <line
                  x1={W / 2}
                  y1={H / 2}
                  x2={n.x}
                  y2={n.y}
                  stroke={lit ? 'var(--brand-gold)' : 'currentColor'}
                  strokeOpacity={lit ? 1 : 0.35}
                  strokeWidth={lit ? 2 : 1}
                />
                <circle cx={n.x} cy={n.y} r={5} fill={lit ? 'var(--brand-gold)' : 'currentColor'} fillOpacity={lit ? 1 : 0.6} />
                <text x={n.x} y={n.y + (n.y > H / 2 ? 20 : -12)} textAnchor="middle" fontSize={12} fill="currentColor">
                  {n.label.length > 26 ? `${n.label.slice(0, 25)}...` : n.label}
                </text>
              </g>
            );
          })}
          <circle cx={W / 2} cy={H / 2} r={7} fill="currentColor" />
          <text x={W / 2} y={H / 2 + 24} textAnchor="middle" fontSize={13} fontWeight={600} fill="currentColor">
            {subject.label.length > 30 ? `${subject.label.slice(0, 29)}...` : subject.label}
          </text>
        </svg>
        <p className={cn('mt-1 min-h-5 text-center text-sm', litPredicate ? 'text-brand-gold' : 'text-brand-ivory/60')} aria-live="off">
          {litPredicate ? phraseFor(litPredicate.p) : t('graphIdle')}
        </p>
      </div>
    </div>
  );
}
