import { getTranslations } from 'next-intl/server';

import ContributeHubPageClient from './page-client';

export async function generateMetadata() {
  const t = await getTranslations('pageTitles');
  return { title: t('contribute') };
}

export default function ContributePage() {
  return <ContributeHubPageClient />;
}
