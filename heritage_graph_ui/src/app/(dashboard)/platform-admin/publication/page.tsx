import { Suspense } from "react";

import { PublicationHealth } from "@/components/platform-admin/insights/publication-health";
import { RowsSkeleton } from "@/components/platform-admin/insights/shared";

export default function PublicationHealthPage() {
  return (
    <Suspense fallback={<RowsSkeleton />}>
      <PublicationHealth />
    </Suspense>
  );
}
