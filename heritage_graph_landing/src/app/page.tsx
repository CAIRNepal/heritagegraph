import { Suspense } from "react";
import Link from "next/link";
import { SearchBox } from "@/components/landing/SearchBox";
import { CategoryGrid, CategoryGridSkeleton } from "@/components/landing/CategoryGrid";
import { FeaturedRecords, FeaturedSkeleton } from "@/components/landing/FeaturedRecords";
import { Provenance } from "@/components/landing/Provenance";
import { ContributeCallout } from "@/components/landing/ContributeCallout";

// Data comes from the live API; never bake counts or cards in at build time.
export const dynamic = "force-dynamic";

export default function HomePage() {
  return (
    <>
      <section className="mx-auto max-w-4xl px-5 py-16 text-center md:px-8 md:py-24">
        <h1 className="text-display">Explore Nepal&apos;s Cultural Heritage</h1>
        <p className="mx-auto mt-6 max-w-[65ch] font-serif text-xl text-muted-foreground">
          Discover the people, places, events and traditions that make up Nepal&apos;s heritage,
          connected through an open linked-data graph.
        </p>
        <div className="mx-auto mt-10 max-w-3xl text-left">
          <SearchBox />
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-16 md:px-8" aria-labelledby="categories-h">
        <h2 id="categories-h" className="mb-6 border-b pb-3 text-3xl">
          Browse by category
        </h2>
        <Suspense fallback={<CategoryGridSkeleton />}>
          <CategoryGrid />
        </Suspense>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-20 md:px-8" aria-labelledby="featured-h">
        <div className="mb-6 flex items-baseline justify-between border-b pb-3">
          <h2 id="featured-h" className="text-3xl">
            Featured records
          </h2>
          <Link href="/explore" className="label-caps text-accent hover:underline">
            View all
          </Link>
        </div>
        <Suspense fallback={<FeaturedSkeleton />}>
          <FeaturedRecords />
        </Suspense>
      </section>

      <Provenance />
      <ContributeCallout />
    </>
  );
}
