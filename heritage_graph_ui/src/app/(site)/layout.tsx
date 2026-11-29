import type { ReactNode } from 'react';

import { PublicShell } from '@/components/public-shell';

/** Reading surfaces: the public shell (top bar, page, footer; no sidebar). */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return <PublicShell>{children}</PublicShell>;
}
