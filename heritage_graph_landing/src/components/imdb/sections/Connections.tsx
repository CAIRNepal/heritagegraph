import Link from "next/link";

import { Poster } from "@/components/imdb/Poster";
import type { RecordRelation } from "@/lib/heritage-record";

interface ConnectionsProps {
  relations: RecordRelation[];
}

/** Group relations by their reader-facing label, keeping first-seen order. */
export function groupRelations(relations: RecordRelation[]): { label: string; items: RecordRelation[] }[] {
  const groups = new Map<string, RecordRelation[]>();
  for (const r of relations) groups.set(r.label, [...(groups.get(r.label) ?? []), r]);
  return [...groups].map(([label, items]) => ({ label, items }));
}

/**
 * How this record is connected to others. Each group is named by its ontology
 * predicate ("Dedicated to", "Located at"), so the reader sees why two records are linked.
 * Targets with a page link to it; others (a place or tradition with no page yet) are plain text.
 */
export function Connections({ relations }: ConnectionsProps) {
  return (
    <div className="space-y-6">
      {groupRelations(relations).map((g) => (
        <section key={g.label} aria-label={g.label}>
          <h3 className="label-caps mb-2 text-muted-foreground">{g.label}</h3>
          <ul className="grid gap-3 sm:grid-cols-2">
            {g.items.map((r) => {
              const t = r.target;
              const body = (
                <>
                  {t.slug && <Poster name={t.name} image={t.image} category={t.category} className="size-14 shrink-0" />}
                  <span className="min-w-0">
                    <span className="block font-serif text-lg leading-5 group-hover:underline">{t.name}</span>
                    <span className="block text-sm text-muted-foreground">{t.classLabel}</span>
                  </span>
                </>
              );
              return (
                <li key={`${r.predicate}-${r.direction}-${t.slug ?? t.name}`}>
                  {t.slug ? (
                    <Link href={`/heritage/${t.slug}`} className="group flex items-center gap-3 border bg-surface-low p-2">
                      {body}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 border bg-surface-low p-3">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
