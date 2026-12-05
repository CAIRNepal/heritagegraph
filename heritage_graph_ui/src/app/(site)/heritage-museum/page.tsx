import { Suspense } from 'react';

import { HeritageMindMapClient } from './heritage-museum-client';
import { MandalaLoader } from './components/MandalaLoader';

export const metadata = {
  title: 'Heritage Museum · HeritageGraph',
  description:
    "Nepal's heritage as one collection: every record as an exhibit, on a map of Nepal, on a timeline and through its connections, each with its source.",
  openGraph: {
    title: 'Heritage Museum · HeritageGraph',
    description:
      'One collection, four lenses — exhibit, map, timeline, connections — over a CIDOC-CRM knowledge graph with per-record sources.',
    type: 'website',
  },
};

export default function HeritageMuseumPage() {
  // Definite viewport-based height (not flex-1/min-h): the dashboard's
  // main/SidebarInset chain is min-h-svh (growable), so it never bounds this
  // page to the viewport. Without a concrete height the museum's inner CSS grid
  // (graph row + timeline row) can't constrain row 1, so selecting a node lets
  // the StoryPanel grow and pushes the timeline below the fold. A fixed
  // `100svh - var(--site-header-h)` makes h-full/grid resolve and keeps the timeline
  // pinned and on-screen. `-my-4` cancels main's py-4 so the math stays exact.
  return (
    <div className="relative -mx-4 -my-4 flex min-h-[calc(100svh-var(--site-header-h))] flex-col bg-background md:-mx-6 lg:h-[calc(100svh-var(--site-header-h))] lg:overflow-hidden">
      <Suspense
        fallback={
          <div className="flex flex-1 items-center justify-center">
            <MandalaLoader />
          </div>
        }
      >
        <HeritageMindMapClient />
      </Suspense>
    </div>
  );
}
