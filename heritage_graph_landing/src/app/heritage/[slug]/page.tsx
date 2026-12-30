import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { relatedSearch } from "@/components/imdb/ExploreFromRecord";
import { TitlePage } from "@/components/imdb/TitlePage";
import { SITE_URL } from "@/lib/config";
import { isRecordId } from "@/lib/heritage-record";
import { recordJsonLd, recordUrl, serializeJsonLd } from "@/lib/json-ld";
import { leadSentence } from "@/lib/lead-sentence";
import { containingPlace } from "@/lib/record-insights";
import { recordSource } from "@/lib/record-source-instance";

// Pages are rendered on first request and then served from cache, refreshed in the
// background. Nothing is fetched at build time, so building never needs the backend.
export const revalidate = 300;
export const dynamicParams = true;

export function generateStaticParams() {
  return [];
}

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  if (!isRecordId(slug)) return { title: "Not found | HeritageGraph", robots: { index: false } };
  try {
    const record = await recordSource.get(slug);
    if (!record) return { title: "Not found | HeritageGraph", robots: { index: false } };
    const description =
      record.summary ||
      leadSentence(record, "en") ||
      [record.type, record.location].filter(Boolean).join(" · ") ||
      "A record in HeritageGraph.";
    const image = record.media[0]?.mediumSrc ?? record.media[0]?.src;
    return {
      title: `${record.name} | HeritageGraph`,
      description,
      alternates: { canonical: recordUrl(SITE_URL, record.slug) },
      openGraph: {
        type: "article",
        title: record.name,
        description,
        url: recordUrl(SITE_URL, record.slug),
        siteName: "HeritageGraph",
        ...(image ? { images: [{ url: image, alt: record.name }] } : {}),
      },
      twitter: { card: image ? "summary_large_image" : "summary", title: record.name, description },
    };
  } catch {
    // The page itself will surface the outage; metadata should never be the thing that fails.
    return { title: "HeritageGraph" };
  }
}

export default async function HeritageRecordPage({ params }: PageProps) {
  const { slug } = await params;
  if (!isRecordId(slug)) notFound();

  // A thrown error here (backend down) goes to error.tsx; only a true 404 reaches notFound().
  const record = await recordSource.get(slug);
  if (!record) notFound();
  // One URL per record: a local reference for a record that has a Wikidata id redirects to it.
  if (record.slug !== slug) permanentRedirect(`/heritage/${record.slug}`);

  // "Also recorded in X" comes from relations to X, never from a text search for its name.
  const place = containingPlace(record);
  const [related, more, samePlace, versions, shared] = await Promise.all([
    relatedSearch(record, recordSource),
    // Catalogued items rarely have a photograph, so they are not asked to.
    recordSource.list({ category: record.category, limit: 8, withImage: !record.item }).catch(() => []),
    place ? recordSource.atPlace(place.slug, { exclude: record.slug }).catch(() => []) : Promise.resolve([]),
    // The history list is a convenience; its failure must not take the page down.
    record.version ? recordSource.versions(record.slug).catch(() => []) : Promise.resolve([]),
    recordSource.relatedBecause(record.slug).catch(() => []),
  ]);
  const nearby = place && samePlace.length ? { place: place.name, records: samePlace } : undefined;
  const near = new Set(samePlace.map((r) => r.slug));
  // What Connections already lists is not offered again.
  const linked = new Set(record.related);
  const picks = more.filter((r) => r.slug !== record.slug && !near.has(r.slug) && !linked.has(r.slug)).slice(0, 3);
  // "Where it is" already lists the neighbours: sharing only that place says nothing new.
  const because = shared.filter((r) => !nearby || r.because.some((s) => s.slug !== place?.slug));

  return (
    <>
      {recordJsonLd(record, SITE_URL).map((data, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />
      ))}
      <TitlePage record={record} picks={picks} because={because} nearby={nearby} versions={versions} related={related} />
    </>
  );
}
