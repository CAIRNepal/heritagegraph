import { permanentRedirect } from 'next/navigation';

interface StoryPageProps {
  params: Promise<{ segment: string; pk: string }>;
}

/**
 * A story walk showed the same record and the same links as the record page,
 * on a second URL. Two URLs for one object breaks citation, so the walk is
 * now the record page's "Connected records" section.
 */
export default async function StoryPage({ params }: StoryPageProps) {
  const { segment, pk } = await params;
  permanentRedirect(`/records/${segment}/${pk}#threads`);
}
