'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';

import { StateView } from '@/components/state-view';

/** A page that threw while rendering: say so once, offer to try again. */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('states');
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <StateView
      kind="error"
      size="page"
      title={t('crash.title')}
      body={t('crash.body')}
      action={{ label: t('tryAgain'), onClick: reset }}
      secondaryAction={{ label: t('pageNotFound.home'), href: '/' }}
    />
  );
}
