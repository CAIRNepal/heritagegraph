import { getTranslations } from 'next-intl/server';

import { StoryLibrary } from '@/components/story-mode/story-library';

export async function generateMetadata() {
  const t = await getTranslations('nav');
  return { title: `${t('stories')} · HeritageGraph` };
}

/** The story library (spec 010). `?tell=<ref>` starts a telling of one record, for the "Listen to its story" links. */
export default async function StoriesPage({ searchParams }: { searchParams: Promise<{ tell?: string }> }) {
  const { tell } = await searchParams;
  return <StoryLibrary tellRef={tell && /^(Q[1-9]\d{0,11}|hg-[a-z]+-\d{1,12})$/.test(tell) ? tell : undefined} />;
}
