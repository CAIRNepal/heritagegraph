'use client';

import { useTranslations } from 'next-intl';
import { IconInfoCircle } from '@tabler/icons-react';

import { cn } from '@/lib/utils';

/** Shown when the live graph is down and the frozen sample stands in. */
export function SampleBanner({ className }: { className?: string }) {
  const t = useTranslations('states.liveDown');
  return (
    <p
      role="status"
      className={cn(
        'flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning-on-soft',
        className,
      )}
    >
      <IconInfoCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {t('banner')}
    </p>
  );
}
