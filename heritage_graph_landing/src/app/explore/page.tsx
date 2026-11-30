import { Suspense } from "react";
import type { Metadata } from "next";
import { ExploreView } from "@/components/explore/ExploreView";

export const metadata: Metadata = {
  title: "Explore | HeritageGraph",
  description: "Search and browse Nepal's cultural heritage records.",
};

export default function ExplorePage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-7xl px-5 py-16 md:px-8">Loading…</div>}>
      <ExploreView />
    </Suspense>
  );
}
