import { RecordCare } from "@/components/contribute/support/record-care";

export const metadata = { title: "Consent and photos · HeritageGraph" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <RecordCare entityId={id} />;
}
