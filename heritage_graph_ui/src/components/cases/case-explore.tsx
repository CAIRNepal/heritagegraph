'use client';

import { useTranslations } from 'next-intl';

import { Citations } from '@/components/cases/case-sources';
import { Marker } from '@/components/story/story-chrome';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import type { CaseFile } from '@/lib/cases/api';

function initials(name: string) {
  const words = name.split(' ');
  return words.length > 1 ? words[0][0] + words[words.length - 1][0] : words[0].slice(0, 2);
}

/** Stage 1: the order of events, and who was involved. */
export function CaseExplore({ file }: { file: CaseFile }) {
  const t = useTranslations('cases');
  return (
    <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section aria-labelledby="case-night" className="lg:sticky lg:top-24 lg:self-start">
        <h3 id="case-night" className="font-serif text-2xl font-semibold">
          {t('explore.sequence')}
        </h3>
        <ol className="mt-5">
          {file.sequence.map((s, i) => (
            <li key={s.when} className="grid grid-cols-[auto_1fr] gap-x-4 md:grid-cols-[10rem_auto_1fr] md:gap-x-5">
              <p className="col-start-2 text-balance text-sm font-semibold text-story-ink-soft md:col-start-1 md:pt-0.5 md:text-right">
                {s.when}
              </p>
              <div className="col-start-1 row-span-2 row-start-1 flex flex-col items-center md:col-start-2 md:row-span-1">
                <Marker className="mt-1 shrink-0" />
                {i < file.sequence.length - 1 && <span aria-hidden className="w-px flex-1 bg-story-rule" />}
              </div>
              <div className="col-start-2 pb-6 md:col-start-3">
                <p className="max-w-[60ch]">{s.text}</p>
                <Citations file={file} items={s.citations} />
              </div>
            </li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="case-people">
        <h3 id="case-people" className="font-serif text-2xl font-semibold">
          {t('explore.people')}
        </h3>
        <ul className="mt-3 divide-y divide-story-rule">
          {file.people.map((p) => (
            <li key={p.id} className="flex gap-4 py-4">
              <Avatar className="size-10" aria-hidden>
                <AvatarFallback className="bg-secondary text-sm font-semibold text-secondary-foreground">
                  {initials(p.name)}
                </AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="font-semibold">{p.name}</p>
                <p className="text-sm text-story-ink-soft">{p.role}</p>
                <p className="mt-1">{p.outcome}</p>
                <Citations file={file} items={p.citations} />
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
