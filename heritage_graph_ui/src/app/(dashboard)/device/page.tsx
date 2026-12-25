'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useTranslations } from 'next-intl';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getApiErrorMessage } from '@/lib/api-client';
import { answerDeviceRequest, fetchDeviceRequest, type DeviceRequest } from '@/lib/cli-access-api';
import { glassCard } from '@/lib/design';

const SCOPES = ['read', 'contribute', 'review', 'moderate', 'admin'] as const;

function DeviceApproval() {
  const t = useTranslations('device');
  const { data: session } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;
  const linked = useSearchParams().get('code') ?? '';
  const [code, setCode] = useState(linked);
  const [request, setRequest] = useState<DeviceRequest | null>(null);
  const [answer, setAnswer] = useState<'approved' | 'denied' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const lookUp = useCallback(
    async (value: string) => {
      if (!token || !value.trim()) return;
      setBusy(true);
      setError(null);
      try {
        setRequest(await fetchDeviceRequest(token, value.trim()));
      } catch (e) {
        setRequest(null);
        setError(getApiErrorMessage(e, t('invalidCode')));
      } finally {
        setBusy(false);
      }
    },
    [token, t],
  );

  // A link from the terminal only fills the code in; approving stays a click.
  useEffect(() => {
    if (linked) void lookUp(linked);
  }, [linked, lookUp]);

  const respond = async (approve: boolean) => {
    if (!token || !request) return;
    setBusy(true);
    setError(null);
    try {
      await answerDeviceRequest(token, request.user_code, approve);
      setAnswer(approve ? 'approved' : 'denied');
    } catch (e) {
      setError(getApiErrorMessage(e, t('invalidCode')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg space-y-4 p-4 md:p-6">
      <Card className={glassCard}>
        <CardHeader>
          <CardTitle className="font-serif text-xl">{t('title')}</CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {answer ? (
            <Alert>
              <AlertDescription>{t(answer)}</AlertDescription>
            </Alert>
          ) : request ? (
            <>
              <p className="text-sm">{t('asking', { client: request.client_name })}</p>
              <p className="font-mono text-2xl">{request.user_code}</p>
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {SCOPES.filter((scope) => request.scopes.includes(scope)).map((scope) => (
                  <li key={scope}>{t(`scopes.${scope}`)}</li>
                ))}
              </ul>
              <p className="text-sm text-muted-foreground">{t('warning')}</p>
              <div className="flex gap-3">
                <Button onClick={() => void respond(true)} disabled={busy}>
                  {t('approve')}
                </Button>
                <Button variant="outline" onClick={() => void respond(false)} disabled={busy}>
                  {t('deny')}
                </Button>
              </div>
            </>
          ) : (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                void lookUp(code);
              }}
            >
              <Label htmlFor="device-code">{t('codeLabel')}</Label>
              <Input
                id="device-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                autoComplete="off"
                className="font-mono"
              />
              <Button type="submit" disabled={busy || !token || !code.trim()}>
                {t('continue')}
              </Button>
            </form>
          )}
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

export default function DevicePage() {
  return (
    <Suspense>
      <DeviceApproval />
    </Suspense>
  );
}
