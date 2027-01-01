import { Suspense } from "react";

import { AiControls } from "@/components/platform-admin/insights/ai-controls";
import { RowsSkeleton } from "@/components/platform-admin/insights/shared";

export default function AiControlsPage() {
  return (
    <Suspense fallback={<RowsSkeleton />}>
      <AiControls />
    </Suspense>
  );
}
