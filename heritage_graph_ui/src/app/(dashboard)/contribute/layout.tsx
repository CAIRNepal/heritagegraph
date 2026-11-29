'use client';

import type { ReactNode } from 'react';

import { ContributeWelcome } from '@/components/contribute/ContributeWelcome';
import { RequireAuth } from '@/components/require-auth';

/**
 * Contribute flows need a signed-in user. Gated here instead of middleware so we
 * avoid Edge `getToken` / session-cookie mismatches that caused redirect loops with
 * `/auth/login` ("Checking session…" / "Finishing sign-in…"). APIs still enforce auth.
 *
 * Signed out, the page explains contributing before it asks for an account
 * (`ContributeWelcome`); signed in, the contribute hub renders as before.
 *
 * Note: `app/contribute/scan/[id]` lives outside this tree and stays public for QR flows.
 */
export default function ContributeLayout({ children }: { children: ReactNode }) {
  return (
    <RequireAuth
      title="Sign in to contribute"
      description="Contributions are tied to your account. Sign in with Google to continue."
      signedOut={(loginHref) => <ContributeWelcome loginHref={loginHref} />}
    >
      {children}
    </RequireAuth>
  );
}
