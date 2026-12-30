'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Check, Globe } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { type Locale, switchLocales, LOCALE_COOKIE } from '@/i18n/routing';
import { languageInfo } from '@/lib/languages';
import { cn } from '@/lib/utils';

function useSwitchLocale() {
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const switchLocale = (next: Locale) => {
    if (next === locale) return;
    document.cookie = `${LOCALE_COOKIE}=${next};path=/;max-age=${60 * 60 * 24 * 365};samesite=lax`;
    startTransition(() => router.refresh());
  };
  return { locale, isPending, switchLocale };
}

/** Short toggle label: the language's own name, or its code for English. */
function toggleLabel(loc: Locale): string {
  return loc === 'en' ? 'EN' : languageInfo(loc).native;
}

/**
 * The bar's language switch: every offered language in view, the current one filled,
 * as on the landing site. One click, where the dropdown took two.
 */
export function LanguageToggle({ className }: { className?: string }) {
  const t = useTranslations('language');
  const { locale, isPending, switchLocale } = useSwitchLocale();
  return (
    <div role="group" aria-label={t('switchTo')} className={cn('inline-flex h-11 shrink-0 border border-border text-xs', className)}>
      {switchLocales.map((loc) => (
        <button
          key={loc}
          type="button"
          lang={loc}
          aria-pressed={loc === locale}
          disabled={isPending}
          onClick={() => switchLocale(loc)}
          className={cn(
            'cursor-pointer px-3 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-wait',
            loc === locale ? 'bg-foreground font-medium text-background' : 'text-foreground underline-offset-4 hover:underline',
          )}
        >
          {toggleLabel(loc)}
        </button>
      ))}
    </div>
  );
}

/**
 * Language switcher dropdown.
 * Sets the NEXT_LOCALE cookie and refreshes the page to
 * pick up the new locale in server components.
 */
export function LanguageSwitcher() {
  const locale = useLocale() as Locale;
  const t = useTranslations('language');
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  function switchLocale(newLocale: Locale) {
    if (newLocale === locale) return;

    // Set cookie client-side
    document.cookie = `${LOCALE_COOKIE}=${newLocale};path=/;max-age=${60 * 60 * 24 * 365};samesite=lax`;

    // Refresh to apply new locale
    startTransition(() => {
      router.refresh();
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-10 shrink-0 gap-1.5 rounded-none border border-border px-2.5 text-xs font-semibold hover:border-foreground hover:bg-transparent"
          disabled={isPending}
          aria-label={t('switchTo')}
        >
          <Globe className="size-4" aria-hidden="true" />
          <span lang={locale}>{locale.toUpperCase()}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[140px]">
        {switchLocales.map((loc) => (
          <DropdownMenuItem
            key={loc}
            onClick={() => switchLocale(loc)}
            className={loc === locale ? 'bg-accent font-medium' : ''}
          >
            <span lang={loc}>{languageInfo(loc).native}</span>
            {loc === locale && (
              <Check className="ml-auto size-4 text-muted-foreground" aria-hidden="true" />
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
