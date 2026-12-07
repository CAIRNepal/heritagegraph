import { cn } from '@/lib/utils';

interface WordmarkProps {
  className?: string;
}

/**
 * "HeritageGraph" set as on the brand sheet: Cormorant Garamond SemiBold,
 * "Heritage" in Heritage Crimson, "Graph" in Graph Teal (ivory on dark).
 * Live text, so it stays crisp and readable by screen readers as one word.
 * public/brand/hg-wordmark.svg is the outlined version for use outside the app.
 */
export function Wordmark({ className }: WordmarkProps) {
  return (
    <span className={cn('font-serif font-semibold tracking-tight', className)}>
      <span className="text-brand-crimson">Heritage</span>
      <span className="text-wordmark-graph">Graph</span>
    </span>
  );
}
