'use client';

import { ArrowRight, ChevronLeft, Eye } from 'lucide-react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';

import { CaseAssess, primaryButton, type Picks, type Place } from '@/components/cases/case-assess';
import { CaseExplore } from '@/components/cases/case-explore';
import { CaseCompare } from '@/components/cases/case-sources';
import { HgIcon, type HgIconName } from '@/components/hg-icon';
import { StoryContainer, StoryShell } from '@/components/story/story-chrome';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { isApiError } from '@/lib/api-client';
import { fetchCase, type CaseFile } from '@/lib/cases/api';
import { archivalSecondaryButton, archivalTextLink } from '@/lib/shell-styles';
import { cn } from '@/lib/utils';

const STAGES = ['explore', 'compare', 'assess'] as const;
type Stage = (typeof STAGES)[number];
const STAGE_ICONS: Record<Stage, HgIconName> = { explore: 'history', compare: 'manuscript', assess: 'provenance' };

/** Loads one case; a hidden and a missing case read the same. */
export function CaseInvestigation({ slug }: { slug: string }) {
  const t = useTranslations('cases');
  const { data: session, status } = useSession();
  const token = session?.accessToken;
  const [file, setFile] = useState<CaseFile | null>(null);
  const [problem, setProblem] = useState<'notFound' | 'error' | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (status === 'loading') return;
    let live = true;
    fetchCase(slug, token)
      .then((c) => live && (setFile(c), setProblem(null)))
      .catch((e) => live && setProblem(isApiError(e) && e.status === 404 ? 'notFound' : 'error'));
    return () => {
      live = false;
    };
  }, [slug, token, status, attempt]);

  if (file) return <CaseView file={file} />;
  return (
    <StoryShell>
      <StoryContainer className="py-12">
        {problem ? (
          <Empty role="alert">
            <EmptyHeader>
              <EmptyTitle>{t(problem)}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              {problem === 'error' && (
                <Button
                  type="button"
                  className={cn('h-11', archivalSecondaryButton)}
                  onClick={() => (setProblem(null), setAttempt((n) => n + 1))}
                >
                  {t('retry')}
                </Button>
              )}
              <Link href="/cases" className={archivalTextLink}>
                {t('back')}
              </Link>
            </EmptyContent>
          </Empty>
        ) : (
          <div role="status">
            <span className="sr-only">{t('loading')}</span>
            <Skeleton className="h-14 w-3/4 max-w-xl" />
            <Skeleton className="mt-4 h-5 w-1/2 max-w-sm" />
            <Skeleton className="mt-12 h-14 w-full" />
            <Skeleton className="mt-8 h-64 w-full" />
          </div>
        )}
      </StoryContainer>
    </StoryShell>
  );
}

interface CaseViewProps {
  file: CaseFile;
  initialStage?: Stage;
}

/** The three stages: explore the event, compare the accounts, weigh the claims. */
export function CaseView({ file, initialStage = 'explore' }: CaseViewProps) {
  const t = useTranslations('cases');
  const [stage, setStage] = useState<Stage>(initialStage);
  const [picks, setPicks] = useState<Picks>({});
  const [place, setPlace] = useState<Place>({ claim: file.claims[0].id });
  const viaButton = useRef(false);

  // The "next" button disappears with its stage, so focus the new stage's
  // heading. Done as it mounts: the tab panel renders after this component's effects.
  const focusHeading = useCallback((el: HTMLHeadingElement | null) => {
    if (!el || !viaButton.current) return;
    viaButton.current = false;
    window.scrollTo(0, 0);
    el.focus({ preventScroll: true });
  }, []);

  const next = STAGES[STAGES.indexOf(stage) + 1];
  const intro = stage === 'explore';

  return (
    <StoryShell>
      {file.status === 'in_review' && (
        <div role="note" className="bg-warning-soft text-sm text-warning-on-soft">
          <StoryContainer className="flex gap-2.5 py-2.5">
            <Eye aria-hidden className="mt-0.5 size-4 shrink-0" />
            <p>
              <strong>{t('inReview')}.</strong> {t('inReviewNote')}
            </p>
          </StoryContainer>
        </div>
      )}
      <StoryContainer className={intro ? 'pb-10 pt-6 md:pb-14' : 'py-5'}>
        <Link
          href="/cases"
          className="-ml-1 inline-flex items-center gap-1 py-1 text-sm text-story-ink-soft hover:text-story-accent"
        >
          <ChevronLeft aria-hidden className="size-4" />
          {t('back')}
        </Link>
        {intro ? (
          <div className="mt-6 grid gap-x-16 gap-y-6 lg:grid-cols-2">
            <div>
              <h1 className="text-balance font-serif text-5xl font-semibold leading-[1.05] md:text-7xl">{file.title}</h1>
              <ul className="mt-5 space-y-1.5 text-story-ink-soft">
                <li className="flex items-center gap-2.5">
                  <HgIcon name="calendar" size={18} className="shrink-0" aria-hidden />
                  {file.date_label}
                </li>
                <li className="flex items-center gap-2.5">
                  <HgIcon name="place" size={18} className="shrink-0" aria-hidden />
                  {file.place}
                </li>
              </ul>
            </div>
            <div className="max-w-[60ch] lg:pt-2">
              <p className="text-lg md:text-xl">{file.summary}</p>
              <p className="mt-5 text-balance font-serif text-2xl font-semibold md:text-3xl">{file.question}</p>
            </div>
          </div>
        ) : (
          <h1 className="font-serif text-2xl font-semibold md:text-3xl">{file.title}</h1>
        )}
      </StoryContainer>

      <Tabs value={stage} onValueChange={(v) => setStage(v as Stage)} className="gap-0">
        <div className="border-y border-story-rule bg-story-panel">
          <StoryContainer className="px-0 md:px-12">
            <TabsList aria-label={t('stages')} className="grid h-auto w-full grid-cols-3 rounded-none bg-transparent p-0">
              {STAGES.map((s, i) => (
                <TabsTrigger
                  key={s}
                  value={s}
                  className="h-full cursor-pointer flex-col gap-1 whitespace-normal rounded-none border-0 border-b-2 border-transparent px-2 py-3 text-story-ink-soft hover:text-story-ink focus-visible:ring-inset data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-story-ink dark:data-[state=active]:border-primary dark:data-[state=active]:bg-transparent sm:flex-row sm:justify-start sm:gap-3 sm:px-4 sm:py-4"
                >
                  <HgIcon
                    name={STAGE_ICONS[s]}
                    className={cn('size-5 sm:size-6', s === stage && 'text-story-accent')}
                    aria-hidden
                  />
                  <span className="text-center sm:text-left">
                    <span className="block text-sm font-semibold sm:text-base">
                      {i + 1}. {t(`${s}.tab`)}
                    </span>
                    <span className="hidden font-normal sm:block">{t(`${s}.hint`)}</span>
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </StoryContainer>
        </div>

        {STAGES.map((s) => (
          <TabsContent key={s} value={s}>
            <StoryContainer className="pb-24 pt-8 md:pt-10">
              <h2
                ref={focusHeading}
                tabIndex={-1}
                className={cn('font-serif text-3xl font-semibold outline-none', s === 'assess' && 'sr-only')}
              >
                {t(`${s}.title`)}
              </h2>
              <p className={cn('max-w-[65ch] text-story-ink-soft', s === 'assess' ? 'mb-5' : 'mb-8 mt-2')}>
                {t(`${s}.lead`)}
              </p>
              {s === 'explore' && <CaseExplore file={file} />}
              {s === 'compare' && <CaseCompare file={file} />}
              {s === 'assess' && (
                <CaseAssess
                  file={file}
                  picks={picks}
                  onPick={(id, a) => setPicks((p) => ({ ...p, [id]: a }))}
                  place={place}
                  onPlace={setPlace}
                />
              )}
              {next && (
                <Button
                  type="button"
                  className={cn('mt-10', primaryButton)}
                  onClick={() => {
                    viaButton.current = true;
                    setStage(next);
                  }}
                >
                  {t('next', { stage: t(`${next}.tab`) })}
                  <ArrowRight aria-hidden />
                </Button>
              )}
            </StoryContainer>
          </TabsContent>
        ))}
      </Tabs>
    </StoryShell>
  );
}
