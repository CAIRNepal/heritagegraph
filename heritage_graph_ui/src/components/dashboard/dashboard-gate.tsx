'use client';

import type { ReactNode } from 'react';

import { SignedOutRedirect } from '@/components/signed-out-redirect';

const toResearchers = () => '/researchers#statistics';

/**
 * The dashboard is a contributor's overview. Its public part — what is in the
 * graph — lives on the researchers' page, where a signed-out visitor is sent.
 */
export function DashboardGate({ children }: { children: ReactNode }) {
  return <SignedOutRedirect to={toResearchers}>{children}</SignedOutRedirect>;
}
