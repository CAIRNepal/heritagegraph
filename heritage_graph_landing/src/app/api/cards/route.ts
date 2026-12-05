import { NextResponse, type NextRequest } from "next/server";

import { isRecordId } from "@/lib/heritage-record";
import { recordSource } from "@/lib/record-source-instance";

const MAX_IDS = 12;

/** Cards for a list of record ids (Recently viewed, Saved). Unknown or malformed ids are dropped. */
export async function GET(request: NextRequest) {
  const ids = (request.nextUrl.searchParams.get("ids") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(isRecordId)
    .slice(0, MAX_IDS);
  if (ids.length === 0) return NextResponse.json({ results: [] });
  try {
    const results = await recordSource.cards(ids);
    return NextResponse.json(
      { results },
      { headers: { "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=600" } },
    );
  } catch (e) {
    console.error("[cards] catalog error:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "Temporarily unavailable." }, { status: 502 });
  }
}
