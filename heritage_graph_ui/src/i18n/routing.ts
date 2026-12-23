/**
 * i18n configuration constants.
 * We use cookie-based locale detection (no URL prefix changes)
 * to avoid restructuring existing routes.
 *
 * The interface languages come from the language registry
 * (tools/languages.yaml, ADR 0003). `active` languages are offered in the
 * switch; `frozen` ones (Nepali) still load from their message file for anyone
 * whose cookie already names them, but are not offered and get no new keys.
 */

export const locales = ['en', 'tr', 'ne'] as const;
export const defaultLocale = 'en' as const;

export type Locale = (typeof locales)[number];

/** Interface languages offered in the language switch, in display order. */
export const switchLocales = ['en', 'tr'] as const satisfies readonly Locale[];

/** Cookie name used to persist the user's locale preference */
export const LOCALE_COOKIE = 'NEXT_LOCALE';

/** Nepali numeral mapping */
export const NEPALI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'] as const;

/** Convert Arabic numerals to Devanagari */
export function toNepaliDigits(num: number | string): string {
  return String(num)
    .split('')
    .map((ch) => (/\d/.test(ch) ? NEPALI_DIGITS[parseInt(ch)] : ch))
    .join('');
}
