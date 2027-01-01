'use client';

import Link from "next/link";
import { signIn, useSession } from 'next-auth/react';
import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  describeAuthUrlError,
  missingGoogleOAuthConfigMessage,
} from '@/lib/auth-errors';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { archivalPrimaryButton, archivalSecondaryButton } from '@/lib/shell-styles';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import type { DevIdentity } from '@/lib/dev-identities';

interface LoginRedirectPageClientProps {
  googleOAuthConfigured: boolean;
  devAuthEnabled: boolean;
  /** Fixed mock identities; empty unless the server enabled dev auth. */
  devIdentities?: DevIdentity[];
}

/** Same-origin path only; avoid open redirects and loops back to this page. */
/** Map the error code from the dev-credentials provider to what the user should do. */
export function devSignInErrorMessage(code: string): string {
  if (code === 'DevLoginThrottled') {
    return 'Too many sign-in attempts. Wait a few minutes, then try again.';
  }
  if (code === 'DevLoginNotAllowed') {
    return 'This email is not allowed for dev sign-in on this server.';
  }
  return 'Dev sign-in failed. Ensure DEBUG=True and HERITAGEGRAPH_DEV_AUTH=true on the backend.';
}

function safeCallbackUrl(raw: string | null): string {
  if (!raw) return '/dashboard';
  const path = raw.trim();
  if (!path.startsWith('/')) return '/dashboard';
  if (path === '/auth/login' || path.startsWith('/auth/login?')) return '/dashboard';
  return path;
}

/**
 * Google sign-in (primary) with optional DEBUG-gated dev email login.
 */
export default function LoginRedirectPageClient({
  googleOAuthConfigured,
  devAuthEnabled,
  devIdentities = [],
}: LoginRedirectPageClientProps) {
  const { status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [localError, setLocalError] = useState<string | null>(null);
  const [devEmail, setDevEmail] = useState('dev@heritagegraph.local');
  const [devSubmitting, setDevSubmitting] = useState(false);
  const postAuthRedirectDone = useRef(false);

  const callbackUrl = safeCallbackUrl(searchParams.get('callbackUrl'));
  const errorParam = searchParams.get('error');
  const urlMessage = describeAuthUrlError(errorParam);

  useEffect(() => {
    if (status === 'unauthenticated') {
      postAuthRedirectDone.current = false;
    }
  }, [status]);

  useEffect(() => {
    if (status !== 'authenticated') return;
    if (postAuthRedirectDone.current) return;
    postAuthRedirectDone.current = true;
    router.replace(callbackUrl);
  }, [status, router, callbackUrl]);

  if (status === 'loading' || status === 'authenticated') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="space-y-4 text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-primary border-r-transparent" />
          <p className="text-sm text-muted-foreground">
            {status === 'authenticated' ? 'Finishing sign-in…' : 'Checking session…'}
          </p>
        </div>
      </div>
    );
  }

  const configMessage =
    !googleOAuthConfigured && !devAuthEnabled ? missingGoogleOAuthConfigMessage : null;
  const displayError = configMessage || urlMessage || localError;
  const canSignIn = googleOAuthConfigured || devAuthEnabled;

  function continueWithGoogle() {
    setLocalError(null);
    void signIn('google', { callbackUrl }).catch((e) => {
      setLocalError(
        e instanceof Error ? e.message : 'Sign-in could not start. Try again.',
      );
    });
  }

  async function continueWithDevEmail(emailInput: string = devEmail) {
    setLocalError(null);
    const email = emailInput.trim().toLowerCase();
    if (!email) {
      setLocalError('Enter a dev email address.');
      return;
    }

    setDevSubmitting(true);
    try {
      const result = await signIn('dev-credentials', {
        email,
        callbackUrl,
        redirect: false,
      });
      if (result?.error) {
        setLocalError(devSignInErrorMessage(result.error));
        return;
      }
      if (result?.url) {
        router.replace(result.url);
      } else {
        router.replace(callbackUrl);
      }
    } catch (e) {
      setLocalError(
        e instanceof Error ? e.message : 'Dev sign-in could not start. Try again.',
      );
    } finally {
      setDevSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md space-y-6 text-center">
        {displayError && (
          <Alert variant="destructive" className="text-left">
            <AlertTitle>Sign-in issue</AlertTitle>
            <AlertDescription>{displayError}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-3">
          {googleOAuthConfigured ? (
            <>
              <Button className={cn('w-full', archivalPrimaryButton)} type="button" onClick={continueWithGoogle}>
                {displayError ? 'Try again with Google' : 'Continue with Google'}
              </Button>
              <p className="text-xs text-muted-foreground text-center">
                Use the same Google account you intend to contribute with.
              </p>
            </>
          ) : null}

          {devAuthEnabled ? (
            <div className="space-y-3 border border-dashed border-border p-4 text-left">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">Development sign-in</p>
                <Badge variant="outline">Development only</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Development only — no password. Run{' '}
                <code className="text-xs">python manage.py seed_dev_users</code> first.
              </p>
              {devIdentities.length > 0 ? (
                <div className="grid gap-2" data-testid="dev-identities">
                  {devIdentities.map((identity) => (
                    <Button
                      key={identity.email}
                      type="button"
                      variant="outline"
                      className="w-full justify-between"
                      disabled={devSubmitting}
                      onClick={() => void continueWithDevEmail(identity.email)}
                    >
                      <span>Sign in as {identity.label}</span>
                      <span className="text-xs text-muted-foreground">{identity.email}</span>
                    </Button>
                  ))}
                </div>
              ) : null}
              <div className="space-y-2">
                <Label htmlFor="dev-email">Email</Label>
                <Input
                  id="dev-email"
                  type="email"
                  autoComplete="email"
                  value={devEmail}
                  onChange={(e) => setDevEmail(e.target.value)}
                  placeholder="dev@heritagegraph.local"
                />
              </div>
              <Button
                className={cn('w-full', archivalSecondaryButton)}
                type="button"
                variant="secondary"
                disabled={devSubmitting}
                onClick={() => void continueWithDevEmail(devEmail)}
              >
                {devSubmitting ? 'Signing in…' : 'Continue with dev email'}
              </Button>
            </div>
          ) : null}

          {!canSignIn ? (
            <Button className={cn('w-full', archivalSecondaryButton)} type="button" variant="outline" asChild>
              <Link href="/dashboard">Back to home</Link>
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
