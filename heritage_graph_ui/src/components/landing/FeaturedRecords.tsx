'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { useLandingData } from '@/hooks/use-landing-data';
import { fetchFeaturedRecords, type FeaturedRow, type LoadState } from '@/lib/landing-api';
import {
  LANDING_CATEGORIES,
  landingRecordHref,
  landingViewAllHref,
  type LandingCategory,
} from '@/lib/landing-routes';

interface FeaturedRecordsViewProps {
  state: LoadState<FeaturedRow[]>;
}

export function FeaturedRecordsView({ state }: FeaturedRecordsViewProps) {
  const t = useTranslations('landingHome');

  const label = (row: FeaturedRow) =>
    (LANDING_CATEGORIES as readonly string[]).includes(row.resource)
      ? t(`categories.items.${row.resource as LandingCategory}`)
      : row.type;

  return (
    <section className="mx-auto max-w-6xl px-5 py-12 md:px-8">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-serif text-3xl">{t('featured.title')}</h2>
        <Link href={landingViewAllHref()} className="label-caps text-primary underline">
          {t('featured.viewAll')}
        </Link>
      </div>
      <div className="mt-6">
        {state.status === 'loading' && (
          <ul className="grid gap-px border bg-border sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
            {Array.from({ length: 3 }, (_, i) => (
              <li key={i} className="h-44 animate-pulse bg-muted" />
            ))}
          </ul>
        )}
        {state.status === 'error' && (
          <div role="alert" className="border bg-muted p-6 text-sm text-muted-foreground">
            {t('featured.loadError')}
          </div>
        )}
        {state.status === 'ready' && state.data.length === 0 && (
          <div className="border bg-muted p-6 text-sm text-muted-foreground">
            {t('featured.empty')}{' '}
            <Link href={landingViewAllHref()} className="text-primary underline">
              {t('featured.browseMuseum')}
            </Link>
          </div>
        )}
        {state.status === 'ready' && state.data.length > 0 && (
          <ul className="grid gap-px border bg-border sm:grid-cols-2 lg:grid-cols-3">
            {state.data.map((row) => (
              <li key={`${row.resource}-${row.id}`} className="bg-background">
                <Link
                  href={landingRecordHref(row.resource, row.id, row.segment)}
                  className="group flex h-full flex-col gap-3 p-5 hover:bg-muted md:p-6"
                >
                  <span className="label-caps text-primary">{label(row)}</span>
                  <h3 className="font-serif text-2xl group-hover:text-primary">{row.name}</h3>
                  {row.summary && (
                    <p className="line-clamp-3 text-sm text-muted-foreground">{row.summary}</p>
                  )}
                  {row.location_hint && (
                    <p className="mt-auto text-xs text-muted-foreground">{row.location_hint}</p>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function FeaturedRecords() {
  return <FeaturedRecordsView state={useLandingData(fetchFeaturedRecords)} />;
}
