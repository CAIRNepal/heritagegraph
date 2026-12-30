import { sitemapEntries, sitemapXml, xmlResponse } from "@/lib/sitemap";

// Generated on request, so a build never needs the backend; the catalog reads are cached for a day.
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return xmlResponse(sitemapXml(await sitemapEntries()));
}
