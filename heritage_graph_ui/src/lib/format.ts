/**
 * Locale-aware formatting for dates and numbers.
 *
 * Every call site passes the interface locale (`useLocale()` from next-intl, or
 * the `useFormat()` hook) instead of hard-coding `en-US`, so Turkish readers get
 * "22 Ara 2026" and "1.234", not "Dec 22, 2026" and "1,234". The frozen Nepali
 * interface formats like English: its calendar and digits live in
 * `bikram-sambat.ts` and `use-locale-date.ts`.
 */

const INTL_LOCALE: Record<string, string> = { en: 'en-US', tr: 'tr-TR', ne: 'en-US' };

/** The BCP-47 tag `Intl` should use for an interface locale. */
export function intlLocale(locale: string): string {
  return INTL_LOCALE[locale] ?? 'en-US';
}

type DateInput = Date | string | number | null | undefined;

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export const DATE_SHORT: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
export const DATE_LONG: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };
export const DATE_WEEKDAY: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
export const DATE_TIME: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };

/** A date in the interface locale. Returns `fallback` (default: the input as text) when it is not a date. */
export function formatDate(
  locale: string,
  value: DateInput,
  options: Intl.DateTimeFormatOptions = DATE_SHORT,
  fallback?: string,
): string {
  const date = toDate(value);
  if (!date) return fallback ?? (value === null || value === undefined ? '' : String(value));
  return new Intl.DateTimeFormat(intlLocale(locale), options).format(date);
}

/** A date and time in the interface locale. */
export function formatDateTime(locale: string, value: DateInput, fallback?: string): string {
  return formatDate(locale, value, DATE_TIME, fallback);
}

/** A number with the interface locale's grouping. */
export function formatNumber(locale: string, value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(intlLocale(locale), options).format(value);
}
