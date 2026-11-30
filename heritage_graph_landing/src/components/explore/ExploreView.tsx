"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { CATEGORIES } from "@/lib/config";
import {
  fetchDiscovery,
  type CategoryKey,
  type DiscoveryResponse,
  type RecordRow,
} from "@/lib/api";
import { cn } from "@/lib/utils";

// The discovery API requires a type, so there is no "all" view.
const DEFAULT_CATEGORY: CategoryKey = "monuments";
type Sort = "newest" | "name";

function isCategory(v: string | null): v is CategoryKey {
  return CATEGORIES.some((c) => c.slug === v);
}

// The API has no sort parameter (newest first), so "name" sorts the current page only.
function sortRows(rows: RecordRow[], sort: Sort): RecordRow[] {
  return sort === "name" ? [...rows].sort((a, b) => a.name.localeCompare(b.name)) : rows;
}

export function ExploreView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const q = params.get("q") ?? "";
  const categoryParam = params.get("category");
  const category: CategoryKey = isCategory(categoryParam) ? categoryParam : DEFAULT_CATEGORY;
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "1", 10) || 1);
  const sort: Sort = params.get("sort") === "name" ? "name" : "newest";

  const [draft, setDraft] = useState(q);
  const [data, setData] = useState<DiscoveryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);

  useEffect(() => setDraft(q), [q]);

  function update(next: Record<string, string | undefined>) {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    const qs = sp.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    fetchDiscovery({ type: category, q: q || undefined, page }, ctrl.signal)
      .then((d) => {
        setData(d);
        setLoading(false);
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setError(e instanceof Error ? e.message : "Something went wrong");
        setLoading(false);
      });
    return () => ctrl.abort();
  }, [category, q, page, retry]);

  const rows = useMemo(() => sortRows(data?.results ?? [], sort), [data, sort]);

  return (
    <section className="mx-auto max-w-7xl px-5 py-12 md:px-8 md:py-16">
      <h1 className="text-display">Explore</h1>
      <form
        role="search"
        className="mt-8 flex max-w-2xl border bg-surface-low"
        onSubmit={(e) => {
          e.preventDefault();
          update({ q: draft.trim() || undefined, page: undefined });
        }}
      >
        <label htmlFor="explore-q" className="sr-only">
          Search records
        </label>
        <input
          id="explore-q"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Search monuments, festivals, people…"
          className="min-w-0 flex-1 bg-transparent px-4 py-3 outline-none"
        />
        <button
          type="submit"
          className="label-caps flex items-center gap-2 bg-primary px-5 text-primary-foreground"
        >
          <Search className="size-4" aria-hidden /> Search
        </button>
      </form>

      <div className="mt-8 flex flex-wrap gap-2" role="tablist" aria-label="Category">
        {CATEGORIES.map((c) => {
          const count = data?.counts?.[c.slug as CategoryKey];
          const active = c.slug === category;
          return (
            <button
              key={c.slug}
              role="tab"
              aria-selected={active}
              onClick={() => update({ category: c.slug, page: undefined })}
              className={cn(
                "label-caps border px-4 py-2",
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "bg-surface-low hover:bg-surface-high",
              )}
            >
              {c.label}
              {count !== undefined && <span className="ml-2 opacity-70">{count}</span>}
            </button>
          );
        })}
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <p aria-live="polite">
          {data && !error ? `${data.total} result${data.total === 1 ? "" : "s"}` : " "}
          {q && ` for “${q}”`}
        </p>
        <label className="flex items-center gap-2">
          <span className="label-caps">Order</span>
          <select
            value={sort}
            onChange={(e) => update({ sort: e.target.value === "name" ? "name" : undefined })}
            className="border bg-background px-2 py-1"
          >
            <option value="newest">Newest first</option>
            <option value="name">Name A–Z (this page only)</option>
          </select>
        </label>
      </div>

      <div className="mt-4" aria-busy={loading}>
        {error ? (
          <div role="alert" className="border border-error p-6">
            <p className="text-error">Could not load records. {error}</p>
            <button
              onClick={() => setRetry((n) => n + 1)}
              className="label-caps mt-3 border px-4 py-2 hover:bg-surface-high"
            >
              Try again
            </button>
          </div>
        ) : loading && !data ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <li key={i} className="h-36 animate-pulse border bg-surface-low" />
            ))}
          </ul>
        ) : rows.length === 0 ? (
          <div className="border bg-surface-low p-8 text-center">
            <p className="font-serif text-xl">No records found</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Try a different search term or category.
            </p>
          </div>
        ) : (
          <ul
            className={cn("grid gap-4 sm:grid-cols-2 lg:grid-cols-3", loading && "opacity-60")}
          >
            {rows.map((r) => (
              <li key={`${r.resource}-${r.id}`} className="border bg-surface-low">
                <Link
                  href={`/view/${r.resource}/${r.id}`}
                  className="block h-full p-5 hover:bg-surface-high"
                >
                  <span className="label-caps text-accent">{r.type}</span>
                  <h2 className="mt-1 text-xl">{r.name}</h2>
                  {r.location_hint && (
                    <p className="mt-1 text-sm text-muted-foreground">{r.location_hint}</p>
                  )}
                  {r.summary && (
                    <p className="mt-3 line-clamp-3 text-sm text-muted-foreground">
                      {r.summary}
                    </p>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      {data && !error && data.total_pages > 1 && (
        <nav className="mt-8 flex items-center justify-between" aria-label="Pagination">
          <button
            disabled={!data.previous}
            onClick={() => update({ page: page > 2 ? String(page - 1) : undefined })}
            className="label-caps border px-4 py-2 enabled:hover:bg-surface-high disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-sm text-muted-foreground">
            Page {data.page} of {data.total_pages}
          </span>
          <button
            disabled={!data.next}
            onClick={() => update({ page: String(page + 1) })}
            className="label-caps border px-4 py-2 enabled:hover:bg-surface-high disabled:opacity-40"
          >
            Next
          </button>
        </nav>
      )}
    </section>
  );
}
