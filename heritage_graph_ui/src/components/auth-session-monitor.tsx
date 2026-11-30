'use client';

import { useCallback, useEffect, useState } from 'react';
import { signOut, useSession } from 'next-auth/react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmActionDialog } from '@/components/confirm-action-dialog';
import { getPublicApiUrl } from '@/lib/api-base';
import { AUTH_UNAUTHENTICATED_EVENT, AUTH_UNAVAILABLE_EVENT } from '@/lib/api-client';
import { TRANSIENT_AUTH_ERROR } from '@/lib/auth-error-classifier';

const RETRY_INTERVAL_MS = 15_000;

/**
 * When the JWT/session carries `error` (Google refresh failure or expired token),
 * show a blocking banner and let the user sign in again.
 */
export function AuthSessionMonitor() {
  const { data: session, status, update } = useSession();
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [apiUnavailable, setApiUnavailable] = useState(false);

  const transient = session?.error === TRANSIENT_AUTH_ERROR;
  const showUnavailable = status === 'authenticated' && (transient || apiUnavailable);

  // The API client reports backend 401/503 via window events.
  useEffect(() => {
    const onUnavailable = () => setApiUnavailable(true);
    // A backend 401 triggers a server-side identity re-check (JWT callback).
    const onUnauthenticated = () => void update();
    window.addEventListener(AUTH_UNAVAILABLE_EVENT, onUnavailable);
    window.addEventListener(AUTH_UNAUTHENTICATED_EVENT, onUnauthenticated);
    return () => {
      window.removeEventListener(AUTH_UNAVAILABLE_EVENT, onUnavailable);
      window.removeEventListener(AUTH_UNAUTHENTICATED_EVENT, onUnauthenticated);
    };
  }, [update]);

  const retry = useCallback(async () => {
    try {
      const res = await fetch(`${getPublicApiUrl()}/health/`, { cache: 'no-store' });
      if (res.ok) setApiUnavailable(false);
    } catch {
      /* still unavailable; try again next tick */
    }
    if (transient) await update();
  }, [transient, update]);

  useEffect(() => {
    if (!showUnavailable) return;
    const id = window.setInterval(() => void retry(), RETRY_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [showUnavailable, retry]);

  if (showUnavailable && (!session?.error || transient)) {
    return (
      <div className="fixed top-0 left-0 right-0 z-[100] flex justify-center p-4 pointer-events-none">
        <Alert className="max-w-lg pointer-events-auto shadow-lg" role="status">
          <AlertTitle>Temporarily unavailable</AlertTitle>
          <AlertDescription>
            <p>Some services are temporarily unavailable. Retrying automatically.</p>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (status !== 'authenticated' || !session?.error) {
    return null;
  }

  const message =
    session.errorDescription ||
    'Your session is no longer valid. Please sign in again.';

  return (
    <>
      <ConfirmActionDialog
        open={signOutConfirmOpen}
        onOpenChange={setSignOutConfirmOpen}
        title="Sign out and continue?"
        description="You will be signed out on this device, then redirected to the sign-in page."
        confirmLabel="Continue"
        confirmVariant="destructive"
        onConfirm={async () => {
          setSignOutConfirmOpen(false);
          await signOut({ callbackUrl: '/auth/login' });
        }}
      />
      <div className="fixed top-0 left-0 right-0 z-[100] flex justify-center p-4 pointer-events-none">
        <Alert variant="destructive" className="max-w-lg pointer-events-auto shadow-lg">
          <AlertTitle>Session needs attention</AlertTitle>
          <AlertDescription className="flex flex-col gap-3">
            <p>{message}</p>
            <Button
              size="sm"
              variant="secondary"
              className="w-fit"
              onClick={() => setSignOutConfirmOpen(true)}
            >
              Sign in again
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    </>
  );
}
