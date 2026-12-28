import { getTranslations } from 'next-intl/server';

import { CaseLibrary } from '@/components/cases/case-library';

export async function generateMetadata() {
  const t = await getTranslations('cases');
  return { title: `${t('eyebrow')} · HeritageGraph` };
}

/** Case files (spec 012): how well is a historical event known? */
export default function CasesPage() {
  return <CaseLibrary />;
}
