import { Suspense } from "react";

import { Bottlenecks } from "@/components/platform-admin/insights/bottlenecks";
import { RowsSkeleton } from "@/components/platform-admin/insights/shared";

export default function BottlenecksPage() {
  return (
    <Suspense fallback={<RowsSkeleton />}>
      <Bottlenecks />
    </Suspense>
  );
}
