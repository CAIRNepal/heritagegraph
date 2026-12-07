import { useTranslations } from 'next-intl';

import { SearchBox } from '@/components/landing/SearchBox';

export function LandingHero() {
  const t = useTranslations('landingHome.hero');

  return (
    <section className="mx-auto max-w-4xl px-5 py-16 text-center md:px-8 md:py-24">
      <h1 className="text-display">{t('title')}</h1>
      <p className="mx-auto mt-6 max-w-[65ch] font-serif text-xl text-muted-foreground">
        {t('subtitle')}
      </p>
      <div data-hero-search className="mx-auto mt-10 max-w-3xl text-left">
        <SearchBox />
      </div>
    </section>
  );
}
