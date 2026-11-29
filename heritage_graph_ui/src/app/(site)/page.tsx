import { getTranslations } from 'next-intl/server';
import { HomePage as HomeSections } from '@/components/home/HomePage';
import { featuredRecord, searchCorpus } from '@/lib/unesco/featured-record';

/** The search the front page shows a real result for. */
const SAMPLE_SEARCH = 'Bhairav';

export async function generateMetadata() {
  const t = await getTranslations('home.meta');
  return {
    title: { absolute: t('title') },
    description: t('description'),
    openGraph: { title: t('title'), description: t('description'), type: 'website' },
  };
}

/**
 * The public entry experience.
 *
 * `-mx-4 -my-4 md:-mx-6` cancels the dashboard main's padding so full-bleed
 * photography reaches the edge — the same technique the museum route uses.
 *
 * The dashboard that previously lived here now sits at /dashboard, unchanged.
 */
export default function HomePage() {
  return (
    <div className="-mx-4 -my-4 md:-mx-6">
      <HomeSections
        featured={featuredRecord()}
        searchTerm={SAMPLE_SEARCH}
        hits={searchCorpus(SAMPLE_SEARCH, 5)}
      />
    </div>
  );
}
