import type { ReactNode } from 'react';
import { getServerSession } from 'next-auth';

import DashboardLayout from '@/app/(dashboard)/layout';
import SiteLayout from '@/app/(site)/layout';
import { authOptions } from '@/lib/auth';

/**
 * Public route group for pages that anonymous visitors may open but that signed-in
 * users also reach from the workspace (today: the entity page).
 *
 * It sits under the root layout like `(dashboard)` and `(site)`, so moving between
 * them keeps the providers, fonts and locale. The shell adapts to the session:
 * signed-in viewers get the workspace shell (sidebar), anonymous viewers the public
 * shell (no sidebar). The session is read on the server so the shell is right on the
 * first paint and never swaps after hydration.
 */
export default async function EntityGroupLayout({ children }: { children: ReactNode }) {
  const session = await getServerSession(authOptions);
  const Shell = session ? DashboardLayout : SiteLayout;
  return <Shell>{children}</Shell>;
}
