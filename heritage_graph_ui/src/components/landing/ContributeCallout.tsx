import Link from 'next/link';
import { useTranslations } from 'next-intl';

/**
 * `/contribute` is gated client-side by RequireAuth, which shows the Google
 * sign-in prompt to signed-out visitors, so the CTA needs no auth logic itself.
 */
export function ContributeCallout() {
  const t = useTranslations('landingHome.contribute');

  return (
    <section className="mx-auto max-w-6xl px-5 pb-20 md:px-8" aria-labelledby="contribute-h">
      <div className="flex flex-col gap-6 border bg-muted p-8 md:flex-row md:items-center md:justify-between md:p-12">
        <div className="max-w-[60ch]">
          <h2 id="contribute-h" className="font-serif text-3xl">
            {t('title')}
          </h2>
          <p className="mt-3 font-serif text-lg text-muted-foreground">{t('body')}</p>
        </div>
        <Link
          href="/contribute"
          className="label-caps shrink-0 self-start bg-primary px-6 py-3 text-primary-foreground hover:bg-primary/90 md:self-auto"
        >
          {t('cta')}
        </Link>
      </div>
    </section>
  );
}
