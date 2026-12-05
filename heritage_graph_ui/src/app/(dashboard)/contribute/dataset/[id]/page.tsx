import { SubmissionDetail } from "@/components/contribute/dataset/SubmissionDetail";

export default async function DatasetSubmissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SubmissionDetail id={id} />;
}
