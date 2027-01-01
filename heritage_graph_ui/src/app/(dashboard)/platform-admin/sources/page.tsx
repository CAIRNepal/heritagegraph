import { Suspense } from "react";

import { SourcePreview } from "@/components/platform-admin/insights/source-preview";
import { RowsSkeleton } from "@/components/platform-admin/insights/shared";

export default function SourcePreviewPage() {
  return (
    <Suspense fallback={<RowsSkeleton />}>
      <SourcePreview />
    </Suspense>
  );
}
