import { NextResponse, type NextRequest } from "next/server";

import { isHeritageCategory } from "@/lib/heritage-record";
import { recordSource } from "@/lib/record-source-instance";

/** Search suggestions for the header combobox. The browser calls this, never the backend directly. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const q = (params.get("q") ?? "").trim().slice(0, 80);
  const categoryParam = params.get("category");
  const category = isHeritageCategory(categoryParam) ? categoryParam : undefined;
  if (categoryParam && !category) {
    return NextResponse.json({ error: "Unknown category." }, { status: 400 });
  }
  try {
    const results = await recordSource.search(q, { category, limit: 6 });
    return NextResponse.json(
      { results },
      { headers: { "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600" } },
    );
  } catch (e) {
    console.error("[suggest] catalog error:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Search is temporarily unavailable." }, { status: 502 });
  }
}
