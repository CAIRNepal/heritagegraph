'use client';

import { useTranslations } from 'next-intl';

/** The contributor's stated confidence, shown only when it is not "certain". */
export function ConfidenceChip({ confidence }: { confidence: string | null | undefined }) {
  const t = useTranslations('record.confidence');
  if (!confidence || confidence === 'certain' || !t.has(confidence)) return null;
  return (
    <span
      title={t('explain')}
      className="inline-flex rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground"
    >
      {t(confidence)}
    </span>
  );
}
