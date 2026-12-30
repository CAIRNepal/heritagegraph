"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Poster } from "@/components/imdb/Poster";
import { fetchCards } from "@/lib/client-records";
import type { RecordCard } from "@/lib/heritage-record";
import { useLocalStore } from "@/lib/use-local-store";
import { useT } from "@/lib/use-t";

const CHUNK = 12;

type State = { status: "loading" } | { status: "error" } | { status: "ready"; cards: RecordCard[] };

/** The visitor's saved records. They live in this browser only; there is no account yet. */
export function SavedList() {
  const t = useT("chrome");
  const { saved } = useLocalStore();
  const key = saved.join("|");
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    if (!key) return;
    const ctrl = new AbortController();
    const ids = key.split("|");
    const chunks = Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) => ids.slice(i * CHUNK, (i + 1) * CHUNK));
    Promise.all(chunks.map((c) => fetchCards(c, ctrl.signal)))
      .then((groups) => {
        const bySlug = new Map(groups.flat().map((c) => [c.slug, c]));
        setState({ status: "ready", cards: ids.flatMap((id) => bySlug.get(id) ?? []) });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setState({ status: "error" });
      });
    return () => ctrl.abort();
  }, [key]);

  if (saved.length === 0) {
    return (
      <div className="border bg-surface-low p-8 text-center">
        <p className="font-serif text-xl">{t("saved.emptyTitle")}</p>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("saved.emptyBody")}
        </p>
        <Link href="/explore" className="mt-4 inline-block border px-4 py-2 text-sm hover:bg-surface-high">
          {t("saved.explore")}
        </Link>
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <p role="alert" className="border border-error p-6">
        {t("saved.error")}
      </p>
    );
  }
  if (state.status === "loading") return <p aria-busy="true">{t("saved.loading")}</p>;
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {state.cards.map((r) => (
        <li key={r.slug} className="min-w-0 border bg-surface-low">
          <Link href={`/heritage/${r.slug}`} className="group flex gap-4 p-3 hover:bg-surface-high">
            <Poster name={r.name} image={r.image} category={r.category} className="size-20 shrink-0" />
            <span className="min-w-0">
              <span className="label-caps text-muted-foreground">{r.type}</span>
              <span className="block font-serif text-lg leading-5 [overflow-wrap:anywhere] group-hover:underline">{r.name}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
