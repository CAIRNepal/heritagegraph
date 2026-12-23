'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { HgIcon, type HgIconName } from '@/components/hg-icon';
import { useLandingData } from '@/hooks/use-landing-data';
import { fetchCategoryCounts, type CategoryCounts, type LoadState } from '@/lib/landing-api';
import { LANDING_CATEGORIES, landingCategoryHref, landingViewAllHref } from '@/lib/landing-routes';
import { useFormat } from '@/hooks/use-format';

const CATEGORY_ICON: Record<(typeof LANDING_CATEGORIES)[number], HgIconName> = {
  monuments: 'temple',
  festivals: 'festival',
  deities: 'deity',
  persons: 'person',
  guthis: 'community',
  rituals: 'ritual',
};

interface CategoryGridViewProps {
  state: LoadState<CategoryCounts>;
}

export function CategoryGridView({ state }: CategoryGridViewProps) {
  const t = useTranslations('landingHome.categories');
  const { number } = useFormat();

  return (
    <section className="mx-auto max-w-6xl px-5 py-12 md:px-8">
      <h2 className="font-serif text-3xl">{t('title')}</h2>
      <div className="mt-6">
        {state.status === 'error' ? (
          <div role="alert" className="border bg-muted p-6 text-sm text-muted-foreground">
            {t('loadError')}{' '}
            <Link href={landingViewAllHref()} className="text-primary underline">
              {t('browseAll')}
            </Link>
          </div>
        ) : (
          <ul
            className="grid grid-cols-2 gap-px border bg-border md:grid-cols-3"
            aria-busy={state.status === 'loading'}
          >
            {LANDING_CATEGORIES.map((slug) => (
              <li key={slug} className="bg-background">
                {state.status === 'loading' ? (
                  <div className="h-28 animate-pulse bg-muted" />
                ) : (
                  <Link
                    href={landingCategoryHref(slug)}
                    className="flex h-full flex-col justify-between gap-6 p-5 hover:bg-muted md:p-6"
                  >
                    <span className="flex items-center gap-2.5 text-muted-foreground">
                      <HgIcon name={CATEGORY_ICON[slug]} size={22} className="text-primary" />
                      <span className="label-caps">{t(`items.${slug}`)}</span>
                    </span>
                    <span className="font-serif text-4xl">
                      {number(state.data[slug] ?? 0)}
                    </span>
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function CategoryGrid() {
  return <CategoryGridView state={useLandingData(fetchCategoryCounts)} />;
}
