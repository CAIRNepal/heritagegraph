import { Suspense } from "react";

import { SearchDemand } from "@/components/platform-admin/insights/search-demand";
import { RowsSkeleton } from "@/components/platform-admin/insights/shared";

export default function SearchDemandPage() {
  return (
    <Suspense fallback={<RowsSkeleton />}>
      <SearchDemand />
    </Suspense>
  );
}
