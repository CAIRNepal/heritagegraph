import { useTranslations } from 'next-intl';

const STEP_KEYS = ['submitted', 'sourced', 'reviewed', 'revisions'] as const;

export function Provenance() {
  const t = useTranslations('landingHome.provenance');

  return (
    <section className="mx-auto max-w-6xl px-5 pb-20 pt-12 md:px-8" aria-labelledby="provenance-h">
      <h2 id="provenance-h" className="mb-6 border-b pb-3 font-serif text-3xl">
        {t('title')}
      </h2>
      <div className="grid gap-10 lg:grid-cols-[1fr_2fr]">
        <div className="space-y-4 font-serif text-lg text-muted-foreground">
          <p>{t('intro1')}</p>
          <p>{t('intro2')}</p>
        </div>
        <ol className="grid gap-px border bg-border sm:grid-cols-2">
          {STEP_KEYS.map((key, i) => (
            <li key={key} className="bg-background p-5 md:p-6">
              <span className="label-caps text-primary">
                {t('stepLabel')} {i + 1}
              </span>
              <h3 className="mt-2 font-serif text-xl">{t(`steps.${key}.title`)}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{t(`steps.${key}.body`)}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
