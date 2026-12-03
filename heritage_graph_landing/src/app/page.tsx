import { SearchBox } from "@/components/landing/SearchBox";
import { HomeRails } from "@/components/imdb/HomeRails";
import { Provenance } from "@/components/landing/Provenance";
import { ContributeCallout } from "@/components/landing/ContributeCallout";

export default function HomePage() {
  return (
    <>
      <section className="mx-auto max-w-4xl px-5 py-12 text-center md:px-8 md:py-16">
        <h1 className="text-display">Explore Nepal&apos;s Cultural Heritage</h1>
        <p className="mx-auto mt-6 max-w-[65ch] font-serif text-xl text-muted-foreground">
          Discover the people, places, events and traditions that make up Nepal&apos;s heritage,
          connected through an open linked-data graph.
        </p>
        <div className="mx-auto mt-10 max-w-3xl text-left">
          <SearchBox />
        </div>
      </section>

      {/* IMDb-style banner and rails on dummy data (src/data/heritage-dummy.ts via the RecordSource).
          The live-API CategoryGrid and FeaturedRecords components are kept for the swap-back. */}
      <HomeRails />

      <Provenance />
      <ContributeCallout />
    </>
  );
}
