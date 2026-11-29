import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';

import { PublicShell } from '@/components/public-shell';

export async function generateMetadata() {
  const t = await getTranslations('pageTitles');
  return { title: t('signIn') };
}

export default function Layout({ children }: { children: ReactNode }) {
  return <PublicShell>{children}</PublicShell>;
}
