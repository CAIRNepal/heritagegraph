import Link from "next/link";
import { fetchFeatured, type RecordRow } from "@/lib/api";
import { CATEGORIES } from "@/lib/config";

const LABELS = Object.fromEntries(CATEGORIES.map((c) => [c.slug, c.label]));

export function FeaturedSkeleton() {
  return (
    <ul className="grid gap-px border bg-border sm:grid-cols-2 lg:grid-cols-3" aria-busy="true">
      {Array.from({ length: 3 }, (_, i) => (
        <li key={i} className="h-44 animate-pulse bg-surface-low" />
      ))}
    </ul>
  );
}

interface FeaturedCardProps {
  row: RecordRow;
}

function FeaturedCard({ row }: FeaturedCardProps) {
  return (
    <li className="bg-background">
      <Link
        href={`/view/${row.resource}/${encodeURIComponent(row.id)}`}
        className="group flex h-full flex-col gap-3 p-5 hover:bg-surface-low md:p-6"
      >
        <span className="label-caps text-accent">{LABELS[row.resource] ?? row.type}</span>
        <h3 className="font-serif text-2xl group-hover:text-accent">{row.name}</h3>
        {row.summary && (
          <p className="line-clamp-3 text-sm text-muted-foreground">{row.summary}</p>
        )}
        {row.location_hint && (
          <p className="mt-auto text-xs text-outline">{row.location_hint}</p>
        )}
      </Link>
    </li>
  );
}

export async function FeaturedRecords() {
  let rows: RecordRow[] | null = null;
  try {
    rows = (await fetchFeatured({ limit: 6 })).results;
  } catch {
    rows = null;
  }

  if (!rows) {
    return (
      <div role="alert" className="border bg-surface-low p-6 text-sm text-muted-foreground">
        Featured records could not be loaded right now. Please try again shortly.
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <div className="border bg-surface-low p-6 text-sm text-muted-foreground">
        No published records are available yet.
      </div>
    );
  }

  return (
    <ul className="grid gap-px border bg-border sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((row) => (
        <FeaturedCard key={`${row.resource}-${row.id}`} row={row} />
      ))}
    </ul>
  );
}
