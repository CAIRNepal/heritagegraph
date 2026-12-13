import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { HgIcon } from '@/components/hg-icon';
import { Button } from '@/components/ui/button';

export async function generateMetadata() {
  const t = await getTranslations('nav');
  return { title: `${t('stories')} · HeritageGraph` };
}

/** Stories are not ready: the page says so. The reader is in stories-client.tsx, unlinked until it ships. */
export default async function StoriesPage() {
  const t = await getTranslations('nav.storiesSoon');
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-2xl flex-col items-start justify-center gap-5 px-6 py-20">
      <span className="flex size-12 items-center justify-center bg-secondary text-secondary-foreground" aria-hidden>
        <HgIcon name="manuscript" size={28} />
      </span>
      <p className="label-caps border border-border px-2 py-1 text-muted-foreground">{t('eyebrow')}</p>
      <h1 className="font-serif text-4xl font-semibold">{t('title')}</h1>
      <p className="text-lg text-muted-foreground">{t('body')}</p>
      <Button asChild>
        <Link href="/heritage-museum">{t('cta')}</Link>
      </Button>
    </main>
  );
}
