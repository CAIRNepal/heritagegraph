import { Suspense } from "react";

import { RecordSkeleton, ReviewRecord } from "@/components/curation/review-record";

export default function ReviewRecordPage() {
  return (
    <Suspense fallback={<RecordSkeleton />}>
      <ReviewRecord />
    </Suspense>
  );
}
