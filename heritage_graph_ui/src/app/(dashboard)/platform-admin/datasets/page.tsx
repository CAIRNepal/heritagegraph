import { Suspense } from "react";

import { DatasetLedger } from "@/components/platform-admin/insights/dataset-ledger";
import { RowsSkeleton } from "@/components/platform-admin/insights/shared";

export default function DatasetLedgerPage() {
  return (
    <Suspense fallback={<RowsSkeleton />}>
      <DatasetLedger />
    </Suspense>
  );
}
