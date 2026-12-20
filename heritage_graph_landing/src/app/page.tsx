import { Suspense } from "react";
import { SearchBox } from "@/components/landing/SearchBox";
import { HomeRails } from "@/components/imdb/HomeRails";
import { Provenance } from "@/components/landing/Provenance";
import { RailsSkeleton } from "@/components/landing/Skeletons";
import { CategoryStats, CategoryStatsView } from "@/components/landing/CategoryStats";
import { CountryStats } from "@/components/landing/CountryStats";
import { InkFigure } from "@/ink/InkFigure";
import { InkStage } from "@/ink/InkStage";

// Rendered per request, never at build time: a build has no backend to read, and a page
// prerendered without one would ship its "unavailable" fallback. Backend reads are cached
// for CATALOG_REVALIDATE_SECONDS by the fetch layer, so this stays cheap.
export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <>
      <InkStage>
        {/* Figures sit on the same base line as the search box and match each other's height,
            so the three columns read as one composition rather than three floating parts. */}
        <section className="mx-auto grid grid-cols-2 items-end justify-center gap-x-6 gap-y-8 px-5 pb-12 pt-12 md:px-8 md:pb-16 md:pt-16 lg:grid-cols-[auto_minmax(0,44rem)_auto] lg:gap-x-12">
          <div data-ink-quiet className="col-span-2 text-center lg:order-2 lg:col-span-1">
            {/* Trial: Jost Bold for the hero heading only (brand sans, already loaded as a variable font). */}
            <h1 className="text-balance font-sans text-[2.5rem] font-bold leading-[1.05] tracking-[-0.03em] md:text-[4rem]">
              Explore Cultural Heritage
            </h1>
            <p className="mx-auto mt-6 max-w-[56ch] font-serif text-xl text-muted-foreground">
              Discover the people, places, events and traditions that make up the world&apos;s cultural heritage,
              connected through an open linked-data graph.
            </p>
            <div data-hero-search className="mx-auto mt-8 text-left md:mt-10">
              <SearchBox />
            </div>
          </div>
          <InkFigure
            id="pagoda"
            alt="Ink drawing of a multi-roofed Newar pagoda temple, a monument type of the Kathmandu Valley."
            className="w-28 justify-self-end sm:w-32 lg:order-1 lg:w-44"
          />
          <InkFigure
            id="stupa"
            alt="Ink drawing of a stupa with a domed body and a tiered spire, a place of Buddhist ritual and pilgrimage."
            className="w-[8.25rem] justify-self-start sm:w-[9.4rem] lg:order-3 lg:w-[12.9rem]"
          />
        </section>
      </InkStage>

      <Suspense fallback={<CategoryStatsView />}>
        <CategoryStats />
      </Suspense>

      <Suspense fallback={null}>
        <CountryStats />
      </Suspense>

      {/* Featured banner and category rails, read from the backend catalog. */}
      {/* Search renders at once; the rails stream in, so a slow backend never blanks the page. */}
      <Suspense fallback={<RailsSkeleton />}>
        <HomeRails />
      </Suspense>

      <Provenance />
    </>
  );
}
