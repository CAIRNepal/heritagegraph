import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { versionHref } from "@/components/imdb/RecordVersion";
import { TitlePage } from "@/components/imdb/TitlePage";
import { SITE_URL } from "@/lib/config";
import { isRecordId } from "@/lib/heritage-record";
import { recordUrl } from "@/lib/json-ld";
import { recordSource } from "@/lib/record-source-instance";

/**
 * A record as it was published in one version: the address a citation links to.
 * A published version never changes, so the page is cached like any record page;
 * a withdrawn photograph still disappears from it on the next refresh.
 */
export const revalidate = 300;
export const dynamicParams = true;

export function generateStaticParams() {
  return [];
}

interface PageProps {
  params: Promise<{ slug: string; version: string }>;
}

function versionNumber(raw: string): number | undefined {
  return /^[1-9][0-9]{0,5}$/.test(raw) ? Number(raw) : undefined;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug, version } = await params;
  const number = versionNumber(version);
  if (!isRecordId(slug) || !number) return { title: "Not found | HeritageGraph", robots: { index: false } };
  try {
    const record = await recordSource.get(slug, number);
    if (!record) return { title: "Not found | HeritageGraph", robots: { index: false } };
    return {
      title: `${record.name}, version ${number} | HeritageGraph`,
      description: record.summary || `Version ${number} of a record in HeritageGraph.`,
      // Versions are for citations; search engines index the current record only.
      alternates: { canonical: recordUrl(SITE_URL, record.slug) },
      robots: { index: false, follow: true },
    };
  } catch {
    return { title: "HeritageGraph" };
  }
}

export default async function HeritageRecordVersionPage({ params }: PageProps) {
  const { slug, version } = await params;
  const number = versionNumber(version);
  if (!isRecordId(slug) || !number) notFound();

  const record = await recordSource.get(slug, number);
  if (!record) notFound();
  if (record.slug !== slug) permanentRedirect(versionHref(record.slug, number));

  const versions = await recordSource.versions(record.slug).catch(() => []);
  return <TitlePage record={record} picks={[]} versions={versions} />;
}
