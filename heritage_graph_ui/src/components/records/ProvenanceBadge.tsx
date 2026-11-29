'use client';

/**
 * Where a record's content came from, in the same words on every page.
 *
 * Three tiers a reader needs to tell apart: reviewed by a person, imported by
 * a pipeline and not yet reviewed, and in review. The tier is computed by
 * `provenanceTier` from the record's source; this only names it.
 */

import { useTranslations } from 'next-intl';
import { IconCircleCheck, IconClockHour4, IconInfoCircle } from '@tabler/icons-react';

import type { ProvenanceTier } from '@/lib/heritage-museum/provenance-tier';
import { cn } from '@/lib/utils';

const STYLE: Record<ProvenanceTier, { cls: string; Icon: typeof IconCircleCheck }> = {
  reviewed: { cls: 'bg-primary/10 text-primary', Icon: IconCircleCheck },
  curated: { cls: 'bg-muted text-muted-foreground', Icon: IconInfoCircle },
  imported: { cls: 'bg-warning-soft text-warning-on-soft', Icon: IconInfoCircle },
  inReview: { cls: 'bg-secondary text-secondary-foreground', Icon: IconClockHour4 },
};

interface ProvenanceBadgeProps {
  tier: ProvenanceTier;
  className?: string;
}

export function ProvenanceBadge({ tier, className }: ProvenanceBadgeProps) {
  const t = useTranslations('provenance');
  const { cls, Icon } = STYLE[tier];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium',
        cls,
        className,
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {t(tier)}
    </span>
  );
}
