import { Suspense } from 'react';

import { HeritageMindMapClient } from './heritage-museum-client';
import { MandalaLoader } from './components/MandalaLoader';

export const metadata = {
  title: 'Heritage Museum',
  description:
    "Nepal's heritage as one collection: every record as an exhibit and on a map of Nepal, with its connections and its source.",
  openGraph: {
    title: 'Heritage Museum · HeritageGraph',
    description:
      "Nepal's temples, deities, festivals and places as one collection — exhibit and map — each record with its connections and its source.",
    type: 'website',
  },
};

export default function HeritageMuseumPage() {
  // Definite viewport-based height (not flex-1/min-h): the dashboard's
  // main/SidebarInset chain is min-h-svh (growable), so it never bounds this
  // page to the viewport. Without a concrete height the museum's inner CSS grid
  // (graph row + timeline row) can't constrain row 1, so selecting a node lets
  // the StoryPanel grow and pushes the timeline below the fold. A fixed
  // `100svh - header(3.5rem)` makes h-full/grid resolve and keeps the timeline
  // pinned and on-screen. `-my-4` cancels main's py-4 so the math stays exact.
  return (
    // On a wide screen the museum is an app filling the viewport; on a phone
    // it is a page that scrolls normally (a fixed-height inner scroller put
    // the footer over the content).
    <div className="relative -mx-4 -my-4 flex min-h-[calc(100svh-3.5rem)] flex-col bg-background md:-mx-6 lg:h-[calc(100svh-3.5rem)] lg:overflow-hidden">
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
