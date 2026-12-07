import { Suspense } from "react";
import { SearchBox } from "@/components/landing/SearchBox";
import { HomeRails } from "@/components/imdb/HomeRails";
import { Provenance } from "@/components/landing/Provenance";
import { RailsSkeleton } from "@/components/landing/Skeletons";

// Rendered per request, never at build time: a build has no backend to read, and a page
// prerendered without one would ship its "unavailable" fallback. Backend reads are cached
// for CATALOG_REVALIDATE_SECONDS by the fetch layer, so this stays cheap.
export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <>
      <section className="mx-auto max-w-4xl px-5 pb-10 pt-12 text-center md:px-8 md:pb-14 md:pt-16">
        <h1 className="text-display">Explore Nepal&apos;s Cultural Heritage</h1>
        <p className="mx-auto mt-6 max-w-[65ch] font-serif text-xl text-muted-foreground">
          Discover the people, places, events and traditions that make up Nepal&apos;s heritage,
          connected through an open linked-data graph.
        </p>
        <div data-hero-search className="mx-auto mt-8 max-w-3xl text-left md:mt-10">
          <SearchBox />
        </div>
      </section>

      {/* Featured banner and category rails, read from the backend catalog. */}
      {/* Search renders at once; the rails stream in, so a slow backend never blanks the page. */}
      <Suspense fallback={<RailsSkeleton />}>
        <HomeRails />
      </Suspense>

      <Provenance />
    </>
  );
}
