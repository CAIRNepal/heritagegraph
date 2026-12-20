import { getTranslations } from 'next-intl/server';

import { StoryPlayer } from '@/components/story-mode/story-player';
import { StoryShell } from '@/components/story/story-chrome';
import { parseDeepLink } from '@/lib/stories/deep-link';

export async function generateMetadata() {
  const t = await getTranslations('nav');
  return { title: `${t('stories')} · HeritageGraph` };
}

/** The player. The segment is a story slug; `?ch=2&s=4` opens at a sentence. */
export default async function StoryPlayerPage({
  params,
  searchParams,
}: {
  params: Promise<{ segment: string }>;
  searchParams: Promise<{ ch?: string; s?: string; autoplay?: string }>;
}) {
  const { segment } = await params;
  const link = parseDeepLink(await searchParams);
  return (
    <StoryShell>
      <StoryPlayer slug={segment} startChapter={link.chapter} startSentence={link.sentence} autoplay={link.autoplay} />
    </StoryShell>
  );
}
