import { Suspense } from "react";

import { ContributionDetail } from "@/components/contribute/work/contribution-detail";
import type { ContributionKind } from "@/lib/types/contribution";

export const metadata = {
  title: "Contribution · HeritageGraph",
  description: "Follow one of your contributions from submission to publication.",
};

const KINDS: readonly string[] = ["entity", "relationship", "dataset", "photo"];

interface PageProps {
  params: Promise<{ kind: string; id: string }>;
}

export default async function ContributionDetailPage({ params }: PageProps) {
  const { kind, id } = await params;
  return (
    <Suspense>
      <ContributionDetail
        kind={KINDS.includes(kind) ? (kind as ContributionKind) : null}
        id={decodeURIComponent(id)}
      />
    </Suspense>
  );
}
