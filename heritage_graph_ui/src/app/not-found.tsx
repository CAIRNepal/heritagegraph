import { getTranslations } from 'next-intl/server';

import { PublicShell } from '@/components/public-shell';
import { StateView } from '@/components/state-view';

export async function generateMetadata() {
  const t = await getTranslations('states');
  return { title: t('pageNotFound.title') };
}

/** Any unknown URL: the site's own chrome, a plain sentence, two ways on. */
export default async function NotFound() {
  const t = await getTranslations('states');
  return (
    <PublicShell>
      <StateView
        kind="not-found"
        size="page"
        title={t('pageNotFound.title')}
        body={t('pageNotFound.body')}
        action={{ label: t('pageNotFound.home'), href: '/' }}
        secondaryAction={{ label: t('pageNotFound.explore'), href: '/heritage-museum' }}
      />
    </PublicShell>
  );
}
