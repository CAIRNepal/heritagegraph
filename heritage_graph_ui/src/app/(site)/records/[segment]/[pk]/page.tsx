import { frozenRecordLabel } from '@/lib/unesco/featured-record';

import { RecordClient } from './record-client';

interface RecordPageProps {
  params: Promise<{ segment: string; pk: string }>;
}

/** The record's own name when the frozen corpus has it; the page fills the rest. */
export async function generateMetadata({ params }: RecordPageProps) {
  const { segment, pk } = await params;
  return {
    title: frozenRecordLabel(segment, pk) ?? 'Record',
    description:
      'A HeritageGraph record, the records it is linked to, and where its content comes from.',
  };
}

export default async function RecordPage({ params }: RecordPageProps) {
  const { segment, pk } = await params;
  return <RecordClient segment={segment} pk={pk} />;
}
