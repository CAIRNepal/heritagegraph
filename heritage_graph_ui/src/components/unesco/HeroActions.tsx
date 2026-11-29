'use client';

/**
 * What a visitor can do from the first screen: look something up, walk into
 * the collection, or add to it.
 *
 * The hero used to carry only the name and one line, so the first thing a
 * visitor had to do was scroll and guess. Search goes first because most
 * people arrive with a place or a festival already in mind; the museum takes
 * the query as its own search, so the result is the collection filtered, not a
 * separate results page.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { IconArrowRight, IconSearch } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface HeroActionsProps {
  /** Over the hero photograph, or on the page ground below it. */
  variant?: 'onImage' | 'onSurface';
  className?: string;
}

export function HeroActions({ variant = 'onImage', className }: HeroActionsProps) {
  const t = useTranslations('unescoEntry.actions');
  const router = useRouter();
  const [query, setQuery] = useState('');
  const onImage = variant === 'onImage';

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const q = query.trim();
    router.push(q ? `/heritage-museum?q=${encodeURIComponent(q)}` : '/heritage-museum');
  }

  return (
    <div className={cn('flex w-full max-w-xl flex-col gap-4', className)}>
      <form role="search" onSubmit={submit} className="relative">
        <label htmlFor={`hero-search-${variant}`} className="sr-only">
          {t('searchLabel')}
        </label>
        <IconSearch
          className="pointer-events-none absolute left-4 top-1/2 z-10 size-4.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          id={`hero-search-${variant}`}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('searchPlaceholder')}
          autoComplete="off"
          className="h-12 w-full rounded-full border border-border bg-background/95 pl-11 pr-28 text-base text-foreground shadow-lg outline-none backdrop-blur-sm placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
        />
        <Button
          type="submit"
          size="sm"
          className="absolute right-1.5 top-1/2 h-9 -translate-y-1/2 rounded-full px-4"
        >
          {t('search')}
        </Button>
      </form>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <Link
          href="/heritage-museum"
          className={cn(
            'inline-flex items-center gap-1.5 font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
            onImage ? 'text-white' : 'text-primary',
          )}
        >
          {t('explore')}
          <IconArrowRight className="size-4" aria-hidden="true" />
        </Link>
        <Link
          href="/contribute"
          className={cn(
            'inline-flex items-center gap-1.5 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
            onImage ? 'text-white/85 hover:text-white' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t('contribute')}
        </Link>
      </div>
    </div>
  );
}
