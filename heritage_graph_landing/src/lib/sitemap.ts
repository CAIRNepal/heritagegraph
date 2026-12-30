import { CatalogNotFoundError, fetchCatalogIds, fetchCatalogList } from "@/lib/catalog-api";
import { SITE_URL } from "@/lib/config";
import { CATEGORIES_IN_ORDER } from "@/lib/heritage-record";
import { recordUrl } from "@/lib/json-ld";

/** The most addresses one sitemap file may hold (sitemaps.org). */
export const SITEMAP_PART = 50_000;

export interface SitemapEntry {
  url: string;
  changeFrequency: "daily" | "weekly" | "monthly";
  priority: number;
}

const PAGES: SitemapEntry[] = [
  { url: SITE_URL, changeFrequency: "daily", priority: 1 },
  { url: `${SITE_URL}/explore`, changeFrequency: "daily", priority: 0.8 },
  { url: `${SITE_URL}/how-it-works`, changeFrequency: "monthly", priority: 0.5 },
];

const record = (id: string): SitemapEntry => ({ url: recordUrl(SITE_URL, id), changeFrequency: "weekly", priority: 0.6 });

async function allIds(): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchCatalogIds(cursor);
    ids.push(...page.ids.map((r) => r.id));
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return ids;
}

/** For a backend without the id list: the first 600 records of each category. */
async function firstPages(): Promise<string[]> {
  const ids: string[] = [];
  // A category with no records answers with an empty page.
  for (const category of CATEGORIES_IN_ORDER) {
    for (let page = 1; page <= 10; page++) {
      const data = await fetchCatalogList({ category, page, pageSize: 60 });
      ids.push(...data.results.map((r) => r.id));
      if (page >= data.total_pages) break;
    }
  }
  return ids;
}

/** Every address of the site. With the catalog unavailable, only its own pages. */
export async function sitemapEntries(): Promise<SitemapEntry[]> {
  try {
    let ids: string[];
    try {
      ids = await allIds();
    } catch (e) {
      if (!(e instanceof CatalogNotFoundError)) throw e;
      ids = await firstPages();
    }
    return PAGES.concat(ids.map(record));
  } catch (e) {
    // A partial sitemap is better than a 500 for crawlers.
    console.error("[sitemap] catalog unavailable:", e instanceof Error ? e.message : e);
    return PAGES;
  }
}

const escapeXml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const XMLNS = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"';

export function urlSetXml(entries: SitemapEntry[]): string {
  const urls = entries.map(
    (e) =>
      `<url><loc>${escapeXml(e.url)}</loc><changefreq>${e.changeFrequency}</changefreq><priority>${e.priority}</priority></url>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset ${XMLNS}>\n${urls.join("\n")}\n</urlset>\n`;
}

/** The whole site in one file while it fits, otherwise an index of the parts. */
export function sitemapXml(entries: SitemapEntry[], part = SITEMAP_PART): string {
  if (entries.length <= part) return urlSetXml(entries);
  const files = Array.from(
    { length: Math.ceil(entries.length / part) },
    (_, i) => `<sitemap><loc>${escapeXml(`${SITE_URL}/sitemaps/${i + 1}.xml`)}</loc></sitemap>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex ${XMLNS}>\n${files.join("\n")}\n</sitemapindex>\n`;
}

export function xmlResponse(body: string): Response {
  return new Response(body, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}
