import { CategoryGrid } from '@/components/landing/CategoryGrid';
import { ContributeCallout } from '@/components/landing/ContributeCallout';
import { FeaturedRecords } from '@/components/landing/FeaturedRecords';
import { LandingHero } from '@/components/landing/LandingHero';
import { Provenance } from '@/components/landing/Provenance';

const TITLE = 'HeritageGraph — Explore Cultural Heritage';
const DESCRIPTION =
  'Discover the people, places, events and traditions that make up the world’s cultural heritage, connected through an open linked-data graph.';

export const metadata = {
  title: TITLE,
  description: DESCRIPTION,
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    type: 'website',
  },
};

/**
 * The public landing page at `/`, for signed-in and signed-out visitors alike;
 * it never redirects.
 *
 * `-mx-4 -my-4 md:-mx-6` cancels the site layout's main padding, the same
 * technique the UNESCO entry page and the museum route use.
 */
export default function HomePage() {
  return (
    <div className="-mx-4 -my-4 md:-mx-6">
      <LandingHero />
      <CategoryGrid />
      <FeaturedRecords />
      <Provenance />
      <ContributeCallout />
    </div>
  );
}
