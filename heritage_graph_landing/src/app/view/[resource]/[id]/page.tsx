import { notFound, permanentRedirect } from "next/navigation";
import { isHeritageCategory, type HeritageCategory } from "@/lib/heritage-record";
import { recordSource } from "@/lib/record-source-instance";

/**
 * Legacy route. Old links were `/view/<category>/<database id>`; records now live at
 * `/heritage/<Wikidata id>`. This resolves the old pair to the record and redirects permanently.
 */

// Local-reference prefixes to try for each category. Monuments were once stored in
// two tables, so both are tried.
const LOCAL_KINDS: Record<HeritageCategory, string[]> = {
  monuments: ["monument", "structure"],
  festivals: ["festival"],
  deities: ["deity"],
  persons: ["person"],
  guthis: ["guthi"],
  rituals: ["ritual"],
  places: ["location"],
  traditions: ["tradition"],
  iconography: ["iconography"],
  events: ["event"],
  objects: ["object"],
  manuscripts: ["manuscript"],
  documents: ["document"],
};

interface PageProps {
  params: Promise<{ resource: string; id: string }>;
}

export default async function LegacyRecordPage({ params }: PageProps) {
  const { resource, id } = await params;
  if (!isHeritageCategory(resource) || !/^[0-9]{1,12}$/.test(id)) notFound();
  for (const kind of LOCAL_KINDS[resource]) {
    const record = await recordSource.get(`hg-${kind}-${id}`);
    if (record) permanentRedirect(`/heritage/${record.slug}`);
  }
  notFound();
}
