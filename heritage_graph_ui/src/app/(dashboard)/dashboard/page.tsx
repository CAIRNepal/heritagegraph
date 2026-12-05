'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';
import { IconArrowRight, IconGraph, IconPencilPlus } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { CorpusSummary } from '@/components/dashboard/corpus-summary';
import {
  CataloguePanel,
  CommunityPanel,
  MyRecordsPanel,
  NotificationsPanel,
  ProgressPanel,
  RecentlyPublishedPanel,
  ReviewQueuePanel,
  SignInPanel,
} from '@/components/dashboard/dashboard-panels';
import { fetchGraphStoreAvailable, fetchReviewQueueSize, fetchUserInfo } from '@/lib/dashboard-api';

/**
 * The dashboard: one working view of the archive and of your part in it.
 *
 * Every figure comes from a backend call in lib/dashboard-api.ts. The main
 * column holds what the archive contains and where your own records are in
 * review; the rail holds what is waiting on you (the review queue, for
 * reviewers), your progress, notifications and the community.
 */
export default function Page() {
  const { data: session, status } = useSession();
  const t = useTranslations('dashboard');
  const tHome = useTranslations('dashboard.home');
  const token = status === 'authenticated' ? (session?.accessToken ?? null) : null;

  const [greeting, setGreeting] = useState<string | null>(null);
  useEffect(() => {
    const h = new Date().getHours();
    setGreeting(h < 12 ? t('greetingMorning') : h < 18 ? t('greetingAfternoon') : t('greetingEvening'));
  }, [t]);

  // The review queue shows only to reviewers, and only when it answers.
  const [queueSize, setQueueSize] = useState<number | null>(null);
  useEffect(() => {
    if (!token) {
      setQueueSize(null);
      return;
    }
    let live = true;
    fetchUserInfo(token)
      .then((info) => (info.is_staff || info.reviewer_role ? fetchReviewQueueSize(token) : null))
      .catch(() => null)
      .then((n) => live && setQueueSize(n));
    return () => {
      live = false;
    };
  }, [token]);

  // The RDF store is optional in development; its panel appears only when it answers.
  const [graphStore, setGraphStore] = useState(false);
  useEffect(() => {
    let live = true;
    void fetchGraphStoreAvailable().then((ok) => live && setGraphStore(ok));
    return () => {
      live = false;
    };
  }, []);

  const firstName = session?.user?.name?.split(' ')[0];
  const heading =
    token && firstName
      ? tHome('greeting', { greeting: greeting ?? t('greetingFallback'), name: firstName })
      : tHome('title');

  return (
    <div className="space-y-8 pb-8">
      <header className="flex flex-wrap items-end justify-between gap-x-10 gap-y-5 border-b pb-7 pt-2">
        <div className="max-w-2xl">
          <h1 className="font-serif text-4xl leading-[1.05] text-balance sm:text-5xl">{heading}</h1>
          <p className="mt-3 text-pretty text-base leading-relaxed text-muted-foreground">
            {token ? tHome('introSignedIn') : tHome('introSignedOut')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="outline">
            <Link href="/graphview">
              <IconGraph className="size-4" aria-hidden />
              {tHome('exploreGraph')}
            </Link>
          </Button>
          <Button asChild>
            <Link href="/contribute">
              <IconPencilPlus className="size-4" aria-hidden />
              {tHome('newContribution')}
            </Link>
          </Button>
        </div>
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          {token ? <MyRecordsPanel token={token} /> : null}
          <CataloguePanel />
          <RecentlyPublishedPanel />
        </div>

        <aside className="min-w-0 space-y-6">
          {status === 'unauthenticated' ? <SignInPanel /> : null}
          {token && queueSize !== null ? <ReviewQueuePanel count={queueSize} /> : null}
          {token ? <ProgressPanel token={token} /> : null}
          {token ? <NotificationsPanel token={token} /> : null}
          <CommunityPanel />
        </aside>
      </div>

      {graphStore ? (
        <section aria-labelledby="graph-h" className="space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="graph-h" className="font-serif text-xl">
              {tHome('graph.title')}
            </h2>
            <Link
              href="/graphview"
              className="inline-flex items-center gap-1 text-sm font-medium underline-offset-4 hover:underline"
            >
              {tHome('exploreGraph')}
              <IconArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
          <CorpusSummary />
        </section>
      ) : null}
    </div>
  );
}
