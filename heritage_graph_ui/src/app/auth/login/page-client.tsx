'use client';

import { useTranslations } from 'next-intl';
import { StateView } from '@/components/state-view';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface LoginRedirectPageClientProps {
  googleOAuthConfigured: boolean;
  devAuthEnabled: boolean;
}

/** Same-origin path only; avoid open redirects and loops back to this page. */
function safeCallbackUrl(raw: string | null): string {
  if (!raw) return '/';
  const path = raw.trim();
  if (!path.startsWith('/')) return '/';
  if (path === '/auth/login' || path.startsWith('/auth/login?')) return '/';
  return path;
}

/**
 * Google sign-in (primary) with optional DEBUG-gated dev email login.
 */
export default function LoginRedirectPageClient({
  googleOAuthConfigured,
  devAuthEnabled,
}: LoginRedirectPageClientProps) {
  const { status } = useSession();
  const t = useTranslations('signInPage');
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
    return <StateView kind="loading" size="page" />;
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

  async function continueWithDevEmail() {
    setLocalError(null);
    const email = devEmail.trim().toLowerCase();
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
        setLocalError(
          'Dev sign-in failed. Ensure DEBUG=True and HERITAGEGRAPH_DEV_AUTH=true on the backend.',
        );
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
    <div className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="w-full max-w-sm space-y-6">
        <div>
          <h1 className="font-serif text-3xl leading-tight tracking-[-0.01em]">{t('title')}</h1>
          <p className="mt-3 leading-relaxed text-muted-foreground">{t('why')}</p>
        </div>
        {displayError && (
          <Alert variant="destructive" className="text-left">
            <AlertTitle>{t('issue')}</AlertTitle>
            <AlertDescription>{displayError}</AlertDescription>
          </Alert>
        )}

        <div className="space-y-3">
          {googleOAuthConfigured ? (
            <>
              <Button className="w-full" size="lg" type="button" onClick={continueWithGoogle}>
                {displayError ? t('retryGoogle') : t('google')}
              </Button>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t.rich('agree', {
                  terms: (chunks) => (
                    <Link href="/terms" className="text-primary underline underline-offset-4">
                      {chunks}
                    </Link>
                  ),
                  privacy: (chunks) => (
                    <Link href="/privacy" className="text-primary underline underline-offset-4">
                      {chunks}
                    </Link>
                  ),
                })}
              </p>
            </>
          ) : null}

          {devAuthEnabled ? (
            <div className="space-y-3 rounded-lg border border-dashed p-4 text-left">
              <p className="text-sm font-medium">Dev sign-in</p>
              <p className="text-xs text-muted-foreground">
                Development only — no password. Run{' '}
                <code className="text-xs">python manage.py seed_dev_users</code> first.
              </p>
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
                className="w-full"
                type="button"
                variant="secondary"
                disabled={devSubmitting}
                onClick={() => void continueWithDevEmail()}
              >
                {devSubmitting ? 'Signing in…' : 'Continue with dev email'}
              </Button>
            </div>
          ) : null}

          {!canSignIn ? (
            <Button className="w-full" type="button" variant="outline" asChild>
              <Link href="/">{t('home')}</Link>
            </Button>
          ) : null}
        </div>
        <Link href="/heritage-museum" className="inline-block text-sm text-primary underline-offset-4 hover:underline">
          ← {t('back')}
        </Link>
      </div>
    </div>
  );
}
