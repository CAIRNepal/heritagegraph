"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Poster } from "@/components/imdb/Poster";
import { fetchCards } from "@/lib/client-records";
import type { RecordCard } from "@/lib/heritage-record";
import { clearRecent } from "@/lib/local-store";
import { useLocalStore } from "@/lib/use-local-store";
import { useT } from "@/lib/use-t";

/** Footer strip of records the visitor opened recently; hidden when there are none. */
export function RecentlyViewed() {
  const t = useT("chrome");
  const { recent } = useLocalStore();
  const [resolved, setResolved] = useState<RecordCard[]>([]);
  const key = recent.join("|");

  useEffect(() => {
    if (!key) return;
    const ctrl = new AbortController();
    fetchCards(key.split("|"), ctrl.signal)
      .then((cards) => {
        // Keep the visitor's order (most recent first), whatever order the server answers in.
        const bySlug = new Map(cards.map((c) => [c.slug, c]));
        setResolved(key.split("|").flatMap((s) => bySlug.get(s) ?? []));
      })
      .catch(() => {
        // The strip is a convenience; if it cannot load, it simply does not show.
      });
    return () => ctrl.abort();
  }, [key]);

  if (recent.length === 0 || resolved.length === 0) return null;

  return (
    <section aria-labelledby="recently-viewed-title" className="border-b py-6">
      <div className="mb-3 flex items-center justify-between">
        <h2 id="recently-viewed-title" className="font-serif text-lg">
          {t("footer.recent.title")}
        </h2>
        <button
          type="button"
          onClick={clearRecent}
          className="text-sm text-muted-foreground hover:underline"
        >
          {t("footer.recent.clear")}
        </button>
      </div>
      <ul className="hg-iast flex gap-4 overflow-x-auto pb-1">
        {resolved.map((r) => (
          <li key={r.slug} className="w-28 shrink-0">
            <Link href={`/heritage/${r.slug}`} className="group block" aria-label={r.name}>
              <Poster name={r.name} image={r.image} category={r.category} className="aspect-[3/4] w-full" />
              <span className="mt-1 block truncate text-xs group-hover:underline">{r.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
