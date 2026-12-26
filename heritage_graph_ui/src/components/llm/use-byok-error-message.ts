'use client';

import { useTranslations } from 'next-intl';
import { useCallback } from 'react';

import { getApiErrorMessage } from '@/lib/api-client';
import { ByokError } from '@/lib/llm/byok-client';

/** Turns a failure from the visitor's provider (or our API) into a sentence. */
export function useByokErrorMessage(): (error: unknown) => string {
  const t = useTranslations('byok.errors');
  return useCallback(
    (error: unknown) => {
      if (!(error instanceof ByokError)) return getApiErrorMessage(error);
      const { status, host, vendor } = error.details;
      const base = t(error.code, { status: status ?? 0, host: host ?? '' });
      return vendor ? `${base} ${t('vendorSaid', { message: vendor })}` : base;
    },
    [t],
  );
}
