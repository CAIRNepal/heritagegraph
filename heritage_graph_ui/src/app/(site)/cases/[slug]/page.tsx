import { getTranslations } from 'next-intl/server';

import { CaseInvestigation } from '@/components/cases/case-investigation';

export async function generateMetadata() {
  const t = await getTranslations('cases');
  return { title: `${t('eyebrow')} · HeritageGraph` };
}

export default async function CasePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <CaseInvestigation slug={slug} />;
}
