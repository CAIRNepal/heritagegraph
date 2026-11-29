import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';

import { DashboardGate } from '@/components/dashboard/dashboard-gate';

export async function generateMetadata() {
  const t = await getTranslations('pageTitles');
  return { title: t('statistics') };
}

export default function Layout({ children }: { children: ReactNode }) {
  return <DashboardGate>{children}</DashboardGate>;
}
