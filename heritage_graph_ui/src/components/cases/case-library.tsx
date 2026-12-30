'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { HgIcon } from '@/components/hg-icon';
import { StoryContainer, StoryShell } from '@/components/story/story-chrome';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { fetchCases, type CaseSummary } from '@/lib/cases/api';
import { archivalSecondaryButton } from '@/lib/shell-styles';
import { cn } from '@/lib/utils';

/** The list of case files (spec 012). Reviewers also see cases still in review. */
export function CaseLibrary() {
  const t = useTranslations('cases');
  const { data: session, status } = useSession();
  const token = session?.accessToken;
  const [cases, setCases] = useState<CaseSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (status === 'loading') return;
    let live = true;
    fetchCases(token)
      .then((r) => live && (setCases(r), setFailed(false)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [token, status, attempt]);

  return (
    <StoryShell>
      <StoryContainer className="grid items-end gap-x-16 gap-y-4 py-10 md:py-16 lg:grid-cols-2">
        <h1 className="text-balance font-serif text-5xl font-semibold leading-[1.05] md:text-7xl">{t('title')}</h1>
        <p className="max-w-[60ch] text-lg">{t('lead')}</p>
      </StoryContainer>
      <StoryContainer className="pb-24">
        {failed ? (
          <Empty role="alert">
            <EmptyHeader>
              <EmptyTitle>{t('error')}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button
                type="button"
                className={cn('h-11', archivalSecondaryButton)}
                onClick={() => (setFailed(false), setAttempt((n) => n + 1))}
              >
                {t('retry')}
              </Button>
            </EmptyContent>
          </Empty>
        ) : cases === null ? (
          <div role="status">
            <span className="sr-only">{t('loading')}</span>
            <Skeleton className="h-56 w-full" />
          </div>
        ) : cases.length === 0 ? (
          <Empty className="border border-story-rule">
            <EmptyHeader>
              <EmptyMedia>
                <HgIcon name="manuscript" size={32} aria-hidden />
              </EmptyMedia>
              <EmptyTitle>{t('empty')}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="divide-y divide-story-rule border border-story-rule bg-story-panel">
            {cases.map((c) => (
              <li key={c.slug}>
                <Link
                  href={`/cases/${c.slug}`}
                  className="group grid gap-x-16 gap-y-5 p-5 outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/50 md:p-8 lg:grid-cols-2"
                >
                  <div>
                    <h2 className="text-balance font-serif text-3xl font-semibold group-hover:text-story-accent md:text-4xl">
                      {c.title}
                    </h2>
                    <p className="mt-3 flex items-center gap-2.5 text-story-ink-soft">
                      <HgIcon name="calendar" size={18} className="shrink-0" aria-hidden />
                      {c.date_label}
                    </p>
                    {c.status === 'in_review' && (
                      <Badge className="mt-4 bg-warning-soft text-warning-on-soft">{t('inReview')}</Badge>
                    )}
                  </div>
                  <div className="max-w-[60ch]">
                    <p>{c.summary}</p>
                    <p className="mt-3 text-sm text-story-ink-soft">
                      {t('counts', { claims: c.claim_count, sources: c.source_count })}
                    </p>
                    <span className="mt-4 inline-flex items-center gap-2 font-semibold text-story-accent">
                      {t('open')}
                      <ArrowRight aria-hidden className="size-4" />
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </StoryContainer>
    </StoryShell>
  );
}
