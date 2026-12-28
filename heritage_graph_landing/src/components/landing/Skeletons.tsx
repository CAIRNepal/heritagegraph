"use client";

import { useT } from "@/lib/use-t";

/** Placeholder shapes for content that streams in. Static (no shimmer) so reduced-motion needs no special case. */
export function RailsSkeleton() {
  const t = useT("home");
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-7xl px-5 py-10 md:px-8">
      <span className="sr-only">{t("skeleton.collection")}</span>
      {[0, 1].map((row) => (
        <div key={row} className="mb-12" aria-hidden>
          <div className="mb-4 h-8 w-48 border-l-4 border-border bg-surface-high" />
          <div className="flex gap-4 overflow-hidden">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="w-40 shrink-0 border bg-surface-low md:w-48">
                <div className="aspect-[3/4] bg-surface-high" />
                <div className="space-y-2 p-3">
                  <div className="h-4 w-4/5 bg-surface-high" />
                  <div className="h-3 w-1/2 bg-surface-high" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function PageSkeleton() {
  const t = useT("home");
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-7xl px-5 py-12 md:px-8">
      <span className="sr-only">{t("skeleton.page")}</span>
      <div aria-hidden className="space-y-6">
        <div className="h-12 w-2/3 max-w-xl bg-surface-high" />
        <div className="h-5 w-1/2 max-w-md bg-surface-high" />
        <div className="aspect-video max-h-[24rem] w-full bg-surface-high" />
        <div className="h-4 w-full max-w-[65ch] bg-surface-high" />
        <div className="h-4 w-4/5 max-w-[65ch] bg-surface-high" />
      </div>
    </div>
  );
}
