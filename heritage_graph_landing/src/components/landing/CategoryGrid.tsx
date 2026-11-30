import Link from "next/link";
import { fetchDiscovery, type CategoryKey } from "@/lib/api";
import { CATEGORIES, exploreHref } from "@/lib/config";

export function CategoryGridSkeleton() {
  return (
    <ul className="grid grid-cols-2 gap-px border bg-border md:grid-cols-3" aria-busy="true">
      {CATEGORIES.map((c) => (
        <li key={c.slug} className="h-28 animate-pulse bg-surface-low" />
      ))}
    </ul>
  );
}

export async function CategoryGrid() {
  let counts: Record<CategoryKey, number> | null = null;
  try {
    counts = (await fetchDiscovery({ type: "monuments", page_size: 1 })).counts;
  } catch {
    counts = null;
  }

  if (!counts) {
    return (
      <div role="alert" className="border bg-surface-low p-6 text-sm text-muted-foreground">
        Category counts could not be loaded right now. You can still{" "}
        <Link href="/explore" className="text-accent underline">
          browse all records
        </Link>
        .
      </div>
    );
  }

  return (
    <ul className="grid grid-cols-2 gap-px border bg-border md:grid-cols-3">
      {CATEGORIES.map((c) => (
        <li key={c.slug} className="bg-background">
          <Link
            href={exploreHref(c.slug)}
            className="flex h-full flex-col justify-between gap-6 p-5 hover:bg-surface-low md:p-6"
          >
            <span className="label-caps text-muted-foreground">{c.label}</span>
            <span className="font-serif text-4xl text-foreground">
              {(counts[c.slug as CategoryKey] ?? 0).toLocaleString("en-US")}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
