import { Suspense } from "react";

import { QueueSkeleton, ReviewWorkspace } from "@/components/curation/review-workspace";

export default function ReviewWorkspacePage() {
  return (
    <Suspense fallback={<QueueSkeleton />}>
      <ReviewWorkspace />
    </Suspense>
  );
}
