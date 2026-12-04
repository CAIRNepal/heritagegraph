import { NextResponse } from 'next/server';
import snapshot from '@/data/heritage-demo-kg.json';

/**
 * The labelled "Sample collection": a dated snapshot of the reviewed public
 * knowledge graph (`npm run freeze:kg`). Every record in it was a published
 * Postgres row when frozen. The hand-written corpus (`heritage-demo.json`) is
 * no longer served: its records carry no source and are being re-entered
 * through the contribution pipeline instead. The live graph is the default;
 * this is reached with `?source=demo`.
 */
export async function GET() {
  return NextResponse.json(snapshot, {
    headers: { 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400' },
  });
}
