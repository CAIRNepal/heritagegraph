'use client';

import { useMemo } from 'react';
import { useLocale } from 'next-intl';
import {
  DATE_LONG,
  DATE_SHORT,
  formatDate,
  formatDateTime,
  formatNumber,
} from '@/lib/format';

/**
 * Date and number formatters bound to the interface locale.
 *
 *   const { date, dateTime, number } = useFormat();
 *   <span>{date(item.created_at)}</span>
 */
export function useFormat() {
  const locale = useLocale();
  return useMemo(
    () => ({
      locale,
      /** "22 Dec 2026" / "22 Ara 2026" */
      date: (value: Parameters<typeof formatDate>[1], options: Intl.DateTimeFormatOptions = DATE_SHORT) =>
        formatDate(locale, value, options),
      dateLong: (value: Parameters<typeof formatDate>[1]) => formatDate(locale, value, DATE_LONG),
      dateTime: (value: Parameters<typeof formatDate>[1]) => formatDateTime(locale, value),
      number: (value: number, options?: Intl.NumberFormatOptions) => formatNumber(locale, value, options),
    }),
    [locale],
  );
}
