'use client';

import { useTranslations } from 'next-intl';

import { HgIcon } from '@/components/hg-icon';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { CaseCitation, CaseFile, CaseSource } from '@/lib/cases/api';
import { archivalTextLink } from '@/lib/shell-styles';
import { cn } from '@/lib/utils';

const quietTrigger =
  'cursor-pointer text-left underline decoration-story-rule decoration-1 underline-offset-4 outline-none hover:decoration-story-accent focus-visible:ring-[3px] focus-visible:ring-ring/50';

const findSource = (file: CaseFile, id: string) => file.sources.find((s) => s.id === id);

/** The authors these second-hand sources reach us through, each named once. */
const viaAuthors = (file: CaseFile, sources: CaseSource[]) =>
  [...new Set(sources.map((s) => findSource(file, s.via ?? '')?.author).filter(Boolean))].join('; ');

/** Who wrote it, how far to trust it, and where to read it. */
function SourceFacts({ file, source }: { file: CaseFile; source: CaseSource }) {
  const t = useTranslations('cases');
  const via = source.via ? findSource(file, source.via) : undefined;
  return (
    <div className="space-y-3 text-sm">
      <p className="italic text-story-ink-soft">
        {source.title}, {source.year}
      </p>
      <div>
        <p className="font-semibold">{t('compare.caution')}</p>
        <p>{source.caution}</p>
      </div>
      {via && <p className="text-story-ink-soft">{t('compare.via', { author: via.author })}</p>}
      {source.url && (
        <a
          href={source.url}
          target="_blank"
          rel="noopener noreferrer"
          className={cn('inline-block py-1', archivalTextLink)}
        >
          {t('compare.read')}
        </a>
      )}
    </div>
  );
}

/** An account's author; opens who they were without leaving the claim. */
export function SourceName({ file, id }: { file: CaseFile; id: string }) {
  const source = findSource(file, id);
  if (!source) return <span className="font-semibold">{id}</span>;
  return (
    <Popover>
      <PopoverTrigger className={cn('font-semibold', quietTrigger)}>{source.author}</PopoverTrigger>
      <PopoverContent align="start" collisionPadding={16} className="w-80 max-w-[calc(100vw-2rem)]">
        <p className="font-semibold">{source.author}</p>
        <p className="mb-3 mt-1 text-sm">{source.standpoint}</p>
        <SourceFacts file={file} source={source} />
      </PopoverContent>
    </Popover>
  );
}

/** Citations folded into one quiet button. */
export function Citations({ file, items }: { file: CaseFile; items: CaseCitation[] }) {
  const t = useTranslations('cases');
  const count = t('sourceCount', { count: items.length });
  const cited = items.map((c) => ({ ...c, author: findSource(file, c.source)?.author ?? c.source }));
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`${count}: ${cited.map((c) => `${c.author}, ${c.locator}`).join('; ')}`}
        className={cn('inline-flex items-center gap-1.5 py-1 text-sm text-story-ink-soft', quietTrigger)}
      >
        <HgIcon name="manuscript" size={14} aria-hidden />
        {count}
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={16} className="w-80 max-w-[calc(100vw-2rem)]">
        <ul className="space-y-3 text-sm">
          {cited.map((c) => {
            const source = findSource(file, c.source);
            return (
              <li key={`${c.source}-${c.locator}`}>
                <p className="font-semibold">
                  {c.author}, {c.locator}
                </p>
                <p className="text-story-ink-soft">{source?.title}</p>
                {source?.url && (
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn('inline-block py-1', archivalTextLink)}
                  >
                    {t('compare.read')}
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/** Stage 2: each source in one line, its caveats one press away. */
export function CaseCompare({ file }: { file: CaseFile }) {
  const t = useTranslations('cases');
  const groups = (['direct', 'reported'] as const)
    .map((access) => ({ access, sources: file.sources.filter((s) => s.access === access) }))
    .filter((g) => g.sources.length > 0);
  return (
    <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-2">
      {groups.map(({ access, sources }) => (
        <section key={access} aria-labelledby={`case-${access}`}>
          <h3 id={`case-${access}`} className="font-serif text-2xl font-semibold">
            {t(`compare.${access}`)}
          </h3>
          <p className="mt-1 text-story-ink-soft">
            {access === 'direct' ? t('compare.directNote') : t('compare.via', { author: viaAuthors(file, sources) })}
          </p>
          <Accordion
            type="single"
            collapsible
            defaultValue={access === 'direct' ? sources[0].id : undefined}
            className="mt-4 border border-story-rule bg-story-panel"
          >
            {sources.map((s) => (
              <AccordionItem key={s.id} value={s.id} className="border-story-rule">
                <AccordionTrigger className="px-4 hover:bg-muted hover:no-underline md:px-5">
                  <span>
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-base font-semibold">{s.author}</span>
                      <span className="font-normal text-story-ink-soft">{s.year}</span>
                    </span>
                    <span className="mt-1 block font-normal">{s.standpoint}</span>
                  </span>
                </AccordionTrigger>
                <AccordionContent className="px-4 md:px-5">
                  <SourceFacts file={file} source={s} />
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </section>
      ))}
    </div>
  );
}
