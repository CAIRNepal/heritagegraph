'use client';

import { Search } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { landingSearchHref } from '@/lib/landing-routes';

export function SearchBox() {
  const t = useTranslations('landingHome.search');
  const router = useRouter();
  const [query, setQuery] = useState('');

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    router.push(landingSearchHref(query));
  }

  return (
    <form
      role="search"
      onSubmit={onSubmit}
      className="flex items-center border bg-background focus-within:border-foreground"
    >
      <Search className="ml-4 size-5 shrink-0 text-muted-foreground" aria-hidden />
      <input
        type="search"
        name="q"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t('placeholder')}
        aria-label={t('label')}
        className="min-w-0 flex-1 bg-transparent px-3 py-3.5 outline-none placeholder:text-muted-foreground"
      />
      <button
        type="submit"
        className="label-caps m-1.5 bg-foreground px-5 py-2.5 text-background hover:bg-primary hover:text-primary-foreground"
      >
        {t('submit')}
      </button>
    </form>
  );
}
