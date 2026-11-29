import { getTranslations } from 'next-intl/server';

import { ResearchersClient } from './researchers-client';

export async function generateMetadata() {
  const t = await getTranslations('researchers');
  return { title: t('metaTitle'), description: t('lede') };
}

export default function ResearchersPage() {
  return <ResearchersClient />;
}
