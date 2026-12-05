import { NextResponse } from "next/server";

/**
 * Liveness only: the site process is up. Deliberately does not call the backend,
 * so a backend outage does not make the orchestrator restart a healthy site.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ status: "ok" });
}
