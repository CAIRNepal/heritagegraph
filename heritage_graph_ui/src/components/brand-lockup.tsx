import { BrandMark } from '@/components/brand-mark';
import { Wordmark } from '@/components/wordmark';
import { cn } from '@/lib/utils';

interface BrandLockupProps {
  /** Tagline set under the wordmark, e.g. "Connecting people, culture, and history". */
  tagline: string;
  className?: string;
}

/**
 * The horizontal lockup from the brand sheet: symbol, a thin gold rule, the
 * wordmark and the tagline in tracked caps. Use where there is room for it (the
 * footer); the header keeps the symbol and wordmark alone.
 */
export function BrandLockup({ tagline, className }: BrandLockupProps) {
  return (
    <span className={cn('inline-flex items-center gap-4', className)}>
      <BrandMark className="h-16 w-auto shrink-0" />
      <span aria-hidden className="h-14 w-px shrink-0 bg-brand-gold" />
      <span className="flex flex-col gap-1.5">
        <Wordmark className="text-3xl leading-none" />
        <span className="label-caps text-[0.625rem] text-wordmark-graph">{tagline}</span>
      </span>
    </span>
  );
}
