"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Poster } from "@/components/imdb/Poster";
import type { HeritageRecord } from "@/lib/heritage-record";
import { clearRecent } from "@/lib/local-store";
import { recordSource } from "@/lib/record-source-instance";
import { useLocalStore } from "@/lib/use-local-store";

/** Footer strip of records the visitor opened recently; hidden when there are none. */
export function RecentlyViewed() {
  const { recent } = useLocalStore();
  const [resolved, setResolved] = useState<HeritageRecord[]>([]);
  const key = recent.join("|");

  useEffect(() => {
    let live = true;
    Promise.all(key ? key.split("|").map((s) => recordSource.get(s)) : []).then((rs) => {
      if (live) setResolved(rs.filter((r): r is HeritageRecord => Boolean(r)));
    });
    return () => {
      live = false;
    };
  }, [key]);

  if (recent.length === 0) return null;

  return (
    <section aria-labelledby="recently-viewed-title" className="border-b py-6">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="recently-viewed-title" className="font-serif text-lg">
          Recently viewed
        </h2>
        <button
          type="button"
          onClick={clearRecent}
          className="text-sm text-muted-foreground hover:text-accent"
        >
          Clear all
        </button>
      </div>
      <ul className="flex gap-4 overflow-x-auto pb-1">
        {resolved.map((r) => (
          <li key={r.slug} className="w-28 shrink-0">
            <Link href={`/heritage/${r.slug}`} className="group block" aria-label={r.name}>
              <Poster name={r.name} className="aspect-[3/4] w-full" />
              <span className="mt-1 block truncate text-xs group-hover:text-accent">{r.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
