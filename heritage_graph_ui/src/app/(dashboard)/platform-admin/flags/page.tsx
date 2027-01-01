import { Suspense } from "react";

import { FlagInbox } from "@/components/platform-admin/insights/flag-inbox";
import { RowsSkeleton } from "@/components/platform-admin/insights/shared";

export default function FlagInboxPage() {
  return (
    <Suspense fallback={<RowsSkeleton />}>
      <FlagInbox />
    </Suspense>
  );
}
