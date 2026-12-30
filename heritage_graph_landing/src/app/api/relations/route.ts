import { NextResponse, type NextRequest } from "next/server";

import { CatalogNotFoundError, fetchCatalogRelations } from "@/lib/catalog-api";
import { toRelation } from "@/lib/catalog-mapping";
import { isRecordId } from "@/lib/heritage-record";

const PAGE_SIZE = 100;

/** One page of a record's connections of one sort, for "show more". The browser calls this, never the backend. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const id = params.get("id") ?? "";
  const predicate = params.get("predicate") ?? "";
  const direction = params.get("direction") ?? "";
  const page = Number(params.get("page") ?? "1");
  const type = (params.get("type") ?? "").slice(0, 80);
  const syncreticType = (params.get("syncreticType") ?? "").slice(0, 80);
  if (
    !isRecordId(id) ||
    !/^[A-Za-z0-9_]{1,80}$/.test(predicate) ||
    !["in", "out"].includes(direction) ||
    !Number.isInteger(page) ||
    page < 1
  ) {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  try {
    const data = await fetchCatalogRelations(id, {
      predicate,
      direction,
      page,
      pageSize: PAGE_SIZE,
      type,
      syncreticType,
    });
    return NextResponse.json(
      { results: data.results.map(toRelation), totalPages: data.total_pages },
      { headers: { "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600" } },
    );
  } catch (e) {
    if (e instanceof CatalogNotFoundError) return NextResponse.json({ error: "Not found." }, { status: 404 });
    console.error("[relations] catalog error:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Connections are temporarily unavailable." }, { status: 502 });
  }
}
