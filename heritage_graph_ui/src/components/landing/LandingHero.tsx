import { useTranslations } from 'next-intl';

import { SearchBox } from '@/components/landing/SearchBox';
import { InkFigure } from '@/ink/InkFigure';
import { InkStage } from '@/ink/InkStage';

export function LandingHero() {
  const t = useTranslations('landingHome.hero');
  const ink = useTranslations('landingHome.ink');

  return (
    <InkStage>
      <section className="mx-auto grid grid-cols-2 items-end justify-center gap-x-6 gap-y-8 px-5 py-16 md:px-8 md:py-24 lg:grid-cols-[auto_minmax(0,44rem)_auto] lg:gap-x-12">
        <div data-ink-quiet className="col-span-2 text-center lg:order-2 lg:col-span-1">
          <h1 className="text-display text-balance">{t('title')}</h1>
          <p className="mx-auto mt-6 max-w-[56ch] font-serif text-xl text-muted-foreground">
            {t('subtitle')}
          </p>
          <div data-hero-search className="mx-auto mt-10 text-left">
            <SearchBox />
          </div>
        </div>
        <InkFigure
          id="pagoda"
          alt={ink('pagoda.alt')}
          className="w-28 justify-self-end sm:w-32 lg:order-1 lg:w-44"
        />
        <InkFigure
          id="stupa"
          alt={ink('stupa.alt')}
          className="w-[8.25rem] justify-self-start sm:w-[9.4rem] lg:order-3 lg:w-[12.9rem]"
        />
      </section>
    </InkStage>
  );
}
