import { SITEMAP_PART, sitemapEntries, urlSetXml, xmlResponse } from "@/lib/sitemap";

export const dynamic = "force-dynamic";

/** `/sitemaps/<n>.xml`: one part of the index at `/sitemap.xml`. */
export async function GET(_request: Request, { params }: { params: Promise<{ part: string }> }): Promise<Response> {
  const n = Number(/^([1-9]\d{0,3})\.xml$/.exec((await params).part)?.[1]);
  if (!n) return new Response(null, { status: 404 });
  const entries = (await sitemapEntries()).slice((n - 1) * SITEMAP_PART, n * SITEMAP_PART);
  return entries.length ? xmlResponse(urlSetXml(entries)) : new Response(null, { status: 404 });
}
