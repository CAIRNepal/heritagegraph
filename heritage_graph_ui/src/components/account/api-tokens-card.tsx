'use client';

import { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { SquareTerminal } from 'lucide-react';
import { toast } from 'sonner';

import { ConfirmActionDialog } from '@/components/confirm-action-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getApiErrorMessage } from '@/lib/api-client';
import { fetchApiTokens, revokeApiToken, type ApiTokenSummary } from '@/lib/cli-access-api';
import { glassCard } from '@/lib/design';

interface ApiTokensCardProps {
  token?: string;
}

/** Sign-ins made by the `hg` command line, each of which can be revoked. */
export function ApiTokensCard({ token }: ApiTokensCardProps) {
  const t = useTranslations('apiTokens');
  const format = useFormatter();
  const [rows, setRows] = useState<ApiTokenSummary[] | null>(null);
  const [revoking, setRevoking] = useState<ApiTokenSummary | null>(null);

  const load = useCallback(() => {
    if (!token) return;
    fetchApiTokens(token)
      .then(setRows)
      .catch(() => setRows(null));
  }, [token]);

  useEffect(load, [load]);

  const revoke = async () => {
    if (!token || !revoking) return;
    try {
      await revokeApiToken(token, revoking.id);
      toast.success(t('revoked'));
      load();
    } catch (e) {
      toast.error(getApiErrorMessage(e));
    } finally {
      setRevoking(null);
    }
  };

  return (
    <Card className={glassCard}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <SquareTerminal className="size-5" aria-hidden />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {rows?.length === 0 ? <p className="text-muted-foreground">{t('empty')}</p> : null}
        {rows?.map((row) => (
          <div key={row.id} className="flex items-center justify-between gap-3 border-b pb-3">
            <div>
              <p className="font-medium">
                {row.name} <span className="font-mono text-muted-foreground">…{row.hint}</span>
              </p>
              <p className="text-muted-foreground">
                {t('meta', {
                  scopes: row.scopes.join(', '),
                  expires: format.dateTime(new Date(row.expires_at), { dateStyle: 'medium' }),
                })}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setRevoking(row)}>
              {t('revoke')}
            </Button>
          </div>
        ))}
      </CardContent>
      <ConfirmActionDialog
        open={revoking !== null}
        onOpenChange={(open) => !open && setRevoking(null)}
        title={t('confirmTitle')}
        description={t('confirmDescription')}
        confirmLabel={t('revoke')}
        onConfirm={revoke}
      />
    </Card>
  );
}
