import type { MetadataRoute } from "next";
import { fetchCatalogList } from "@/lib/catalog-api";
import { SITE_URL } from "@/lib/config";
import { CATEGORIES_IN_ORDER } from "@/lib/heritage-record";
import { recordUrl } from "@/lib/json-ld";

// Generated on request and cached for a day, so a build never needs the backend.
export const revalidate = 86_400;
export const dynamic = "force-dynamic";

const PAGE_SIZE = 60;
// Backend window limit is 600 rows per query, so walk each category separately.


export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base: MetadataRoute.Sitemap = [
    { url: SITE_URL, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/explore`, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE_URL}/how-it-works`, changeFrequency: "monthly", priority: 0.5 },
  ];
  try {
    const records: MetadataRoute.Sitemap = [];
    // A category with no records answers with an empty page.
    for (const category of CATEGORIES_IN_ORDER) {
      for (let page = 1; page <= 10; page++) {
        const data = await fetchCatalogList({ category, page, pageSize: PAGE_SIZE });
        for (const r of data.results) {
          records.push({ url: recordUrl(SITE_URL, r.id), changeFrequency: "weekly", priority: 0.6 });
        }
        if (page >= data.total_pages) break;
      }
    }
    return [...base, ...records];
  } catch (e) {
    // A partial sitemap is better than a 500 for crawlers.
    console.error("[sitemap] catalog unavailable:", e instanceof Error ? e.message : e);
    return base;
  }
}
