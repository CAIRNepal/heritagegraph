import { getRequestConfig } from 'next-intl/server';
import { cookies } from 'next/headers';
import { locales, defaultLocale, LOCALE_COOKIE, type Locale } from './routing';

type Messages = Record<string, unknown>;

function isRecord(value: unknown): value is Messages {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Deep-merge `override` onto `base`, so keys missing from a locale fall back to English. */
function withFallback(base: Messages, override: Messages): Messages {
  const merged: Messages = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const existing = merged[key];
    merged[key] = isRecord(existing) && isRecord(value) ? withFallback(existing, value) : value;
  }
  return merged;
}

export default getRequestConfig(async () => {
  // Read locale from cookie, fallback to default
  const cookieStore = await cookies();
  const cookieLocale = cookieStore.get(LOCALE_COOKIE)?.value as Locale | undefined;

  const locale: Locale =
    cookieLocale && locales.includes(cookieLocale) ? cookieLocale : defaultLocale;

  const english: Messages = (await import('../../messages/en.json')).default;
  const messages: Messages =
    locale === defaultLocale
      ? english
      : withFallback(english, (await import(`../../messages/${locale}.json`)).default);

  return {
    locale,
    messages,
    // Nepal timezone for all date formatting
    timeZone: 'Asia/Kathmandu',
    now: new Date(),
    formats: {
      dateTime: {
        short: {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        },
        long: {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          hour: 'numeric',
          minute: 'numeric',
        },
      },
      number: {
        compact: {
          notation: 'compact',
        },
      },
    },
  };
});
