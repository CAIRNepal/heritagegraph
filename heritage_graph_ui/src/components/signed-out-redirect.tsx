'use client';

/**
 * Sends signed-out visitors from a contributor tool to the public page that
 * serves them, once the session is known. Signed-in users see the tool.
 *
 * Client-side on purpose: the Edge middleware's getToken() and the client
 * session have disagreed before (see contribute/layout.tsx), and a signed-in
 * contributor bounced to the museum would be worse than a visitor seeing a
 * spinner for a moment.
 */

import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';

import { StateView } from '@/components/state-view';

interface SignedOutRedirectProps {
  /** Where a signed-out visitor goes, computed from the current path. */
  to: (pathname: string) => string;
  children: ReactNode;
}

export function SignedOutRedirect({ to, children }: SignedOutRedirectProps) {
  const { status } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace(to(window.location.pathname));
    }
  }, [status, router, to]);
  if (status === 'authenticated') return <>{children}</>;
  return <StateView kind="loading" size="page" />;
}
