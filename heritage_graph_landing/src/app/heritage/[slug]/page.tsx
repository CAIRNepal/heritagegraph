import { notFound } from "next/navigation";
import { TitlePage } from "@/components/imdb/TitlePage";
import { recordSource } from "@/lib/record-source-instance";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  const records = await recordSource.list();
  return records.map((r) => ({ slug: r.slug }));
}

export async function generateMetadata({ params }: PageProps) {
  const { slug } = await params;
  const record = await recordSource.get(slug);
  return { title: record ? `${record.name} | HeritageGraph` : "Not found" };
}

export default async function HeritageRecordPage({ params }: PageProps) {
  const { slug } = await params;
  const record = await recordSource.get(slug);
  if (!record) notFound();
  const [related, more] = await Promise.all([
    recordSource.related(slug),
    recordSource.list({ limit: 5 }),
  ]);
  const picks = more.filter((r) => r.slug !== slug).slice(0, 4);
  return <TitlePage record={record} related={related} picks={picks} />;
}
