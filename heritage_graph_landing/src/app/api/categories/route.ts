import { NextResponse } from "next/server";

import { offeredCategories } from "@/lib/heritage-record";
import { recordSource } from "@/lib/record-source-instance";

export const dynamic = "force-dynamic";

/** Which categories to offer in the menu, footer and search box. */
export async function GET() {
  try {
    const { counts } = await recordSource.browse({ pageSize: 1 });
    return NextResponse.json(
      { categories: offeredCategories(counts) },
      { headers: { "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600" } },
    );
  } catch (e) {
    console.error("[categories] catalog error:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Temporarily unavailable." }, { status: 502 });
  }
}
