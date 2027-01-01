import { Suspense } from "react";

import { Coverage } from "@/components/platform-admin/insights/coverage";
import { RowsSkeleton } from "@/components/platform-admin/insights/shared";

export default function CoveragePage() {
  return (
    <Suspense fallback={<RowsSkeleton />}>
      <Coverage />
    </Suspense>
  );
}
