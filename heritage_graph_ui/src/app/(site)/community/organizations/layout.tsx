import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata() {
  const t = await getTranslations('pageTitles');
  return { title: t('organizations') };
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
