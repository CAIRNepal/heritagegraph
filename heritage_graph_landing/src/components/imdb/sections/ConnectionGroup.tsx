"use client";

import Link from "next/link";
import { useState } from "react";

import { Poster } from "@/components/imdb/Poster";
import type { RecordRelation, RelationGroup } from "@/lib/heritage-record";
import { useT } from "@/lib/use-t";

interface ConnectionGroupProps {
  label: string;
  items: RecordRelation[];
  /** The record being read, to ask for the links the page does not hold. */
  recordId?: string;
  /** The backend groups behind this label, with how many links each holds. */
  groups: RelationGroup[];
}

interface Cursor {
  group: number;
  page: number;
}

/** One sort of connection, with a way to see the rest when there are more than the page holds. */
export function ConnectionGroup({ label, items, recordId, groups }: ConnectionGroupProps) {
  const t = useT("recordSections");
  const [loaded, setLoaded] = useState<RecordRelation[] | null>(null);
  const [next, setNext] = useState<Cursor | null>({ group: 0, page: 1 });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const total = groups.reduce((sum, g) => sum + g.total, 0);
  const shown = loaded ?? items;
  const more = Boolean(recordId && next && total > shown.length);

  async function load() {
    if (!recordId || !next) return;
    setBusy(true);
    setFailed(false);
    const group = groups[next.group];
    const query = new URLSearchParams({
      id: recordId,
      predicate: group.predicate,
      direction: group.direction,
      page: String(next.page),
    });
    try {
      const res = await fetch(`/api/relations?${query}`);
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { results: RecordRelation[]; totalPages: number };
      // The first page replaces the sample the page arrived with.
      setLoaded((prev) => [...(prev ?? []), ...body.results]);
      if (next.page < body.totalPages) setNext({ group: next.group, page: next.page + 1 });
      else setNext(next.group + 1 < groups.length ? { group: next.group + 1, page: 1 } : null);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label={label}>
      <h3 className="label-caps mb-2 text-muted-foreground">
        {label}
        {total > shown.length && (
          <span className="ml-2 tabular-nums">{t("connections.showing", { shown: shown.length, total })}</span>
        )}
      </h3>
      <ul className="grid gap-3 sm:grid-cols-2">
        {shown.map((r) => {
          const target = r.target;
          const body = (
            <>
              {target.slug && (
                <Poster name={target.name} image={target.image} category={target.category} className="size-14 shrink-0" />
              )}
              <span className="min-w-0">
                <span className="block font-serif text-lg leading-5 group-hover:underline">{target.name}</span>
                <span className="block text-sm text-muted-foreground">{target.classLabel}</span>
              </span>
            </>
          );
          return (
            <li key={`${r.predicate}-${r.direction}-${target.slug ?? target.name}`}>
              {target.slug ? (
                <Link href={`/heritage/${target.slug}`} className="group flex items-center gap-3 border bg-surface-low p-2">
                  {body}
                </Link>
              ) : (
                <div className="flex items-center gap-3 border bg-surface-low p-3">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      {more && (
        <button
          type="button"
          onClick={load}
          disabled={busy}
          className="label-caps mt-3 inline-flex h-11 items-center border px-5 hover:border-foreground disabled:opacity-60"
        >
          {busy ? t("connections.loading") : t("connections.showMore")}
        </button>
      )}
      {failed && (
        <p role="alert" className="mt-2 text-sm text-error">
          {t("connections.failed")}
        </p>
      )}
    </section>
  );
}
