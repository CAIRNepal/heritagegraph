import { notFound } from "next/navigation";
import { AlsoStated } from "@/components/knowledge/also-stated";
import { EntityOverview } from "@/components/knowledge/entity-page/entity-overview";
import { fetchEntityPage } from "@/lib/knowledge/entity-page-server";
import OntologyViewPageClient from "./page-client";

// Viewer-specific: never statically generated or cached across viewers.
export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ domain: string; id: string }>;
}

export default async function Page({ params }: PageProps) {
  const { domain, id } = await params;
  const result = await fetchEntityPage(domain, id);
  if (result.kind === "not-found") notFound();

  return (
    <div className={["object", "manuscript", "document"].includes(domain) ? "hg-iast space-y-10" : "space-y-10"}>
      {result.kind === "page" ? <EntityOverview page={result.page} /> : null}
      {/* Other datasets' statements, under their own licences; nothing when there are none. */}
      <AlsoStated recordRef={`hg-${domain}-${id}`} />
      {/* Discussion, forks, history and assertions: signed-in users only. */}
      <OntologyViewPageClient requireSession={result.kind === "page"} />
    </div>
  );
}
