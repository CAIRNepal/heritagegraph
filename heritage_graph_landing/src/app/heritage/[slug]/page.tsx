import { notFound } from "next/navigation";
import { TitlePage } from "@/components/imdb/TitlePage";
import { ENTITIES, getEntity } from "@/data/heritage-dummy";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams() {
  return ENTITIES.map((e) => ({ slug: e.slug }));
}

export async function generateMetadata({ params }: PageProps) {
  const { slug } = await params;
  const entity = getEntity(slug);
  return { title: entity ? `${entity.name} | HeritageGraph` : "Not found" };
}

export default async function HeritageTitlePage({ params }: PageProps) {
  const { slug } = await params;
  const entity = getEntity(slug);
  if (!entity) notFound();
  return <TitlePage entity={entity} />;
}
