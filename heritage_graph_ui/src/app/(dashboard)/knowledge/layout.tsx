import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';

import { KnowledgeGate } from '@/components/knowledge/knowledge-gate';

export async function generateMetadata() {
  const t = await getTranslations('pageTitles');
  return { title: t('records') };
}

export default function Layout({ children }: { children: ReactNode }) {
  return <KnowledgeGate>{children}</KnowledgeGate>;
}
