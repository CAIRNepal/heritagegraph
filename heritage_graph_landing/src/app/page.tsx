import { Suspense } from "react";
import { SearchBox } from "@/components/landing/SearchBox";
import { HomeRails } from "@/components/imdb/HomeRails";
import { Provenance } from "@/components/landing/Provenance";
import { RailsSkeleton } from "@/components/landing/Skeletons";
import { CategoryStats, CategoryStatsView } from "@/components/landing/CategoryStats";
import { CountryStats } from "@/components/landing/CountryStats";
import { T } from "@/components/T";
import { BanyanTree } from "@/components/tree/BanyanTree";
import { HeritageTreeSlider } from "@/components/tree/HeritageTreeSlider";

// Rendered per request, never at build time: a build has no backend to read, and a page
// prerendered without one would ship its "unavailable" fallback. Backend reads are cached
// for CATALOG_REVALIDATE_SECONDS by the fetch layer, so this stays cheap.
export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <>
      {/* Search stays the first action; the World Heritage Tree fills the rest of the first viewport. */}
      <section className="mx-auto grid max-w-[1440px] gap-5 px-5 pb-5 pt-6 md:gap-6 md:px-8 md:pb-7 md:pt-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,34rem)] lg:items-end lg:gap-12 lg:pb-10">
        <div>
          <h1 className="text-balance font-sans text-[2.1rem] font-bold leading-[1.05] tracking-[-0.03em] md:text-[3.25rem]">
            <T k="home.hero.title" />
          </h1>
          <p className="mt-3 max-w-[64ch] font-serif text-xl text-muted-foreground">
            <T k="home.hero.lede" />
          </p>
        </div>
        <div data-hero-search>
          <SearchBox />
        </div>
      </section>

      <HeritageTreeSlider>
        <BanyanTree />
      </HeritageTreeSlider>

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
