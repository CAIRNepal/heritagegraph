import { Suspense } from "react";

import { SourceGaps } from "@/components/platform-admin/insights/source-gaps";
import { RowsSkeleton } from "@/components/platform-admin/insights/shared";

export default function SourceGapsPage() {
  return (
    <Suspense fallback={<RowsSkeleton />}>
      <SourceGaps />
    </Suspense>
  );
}
