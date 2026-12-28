import { ConnectionGroup } from "@/components/imdb/sections/ConnectionGroup";
import type { RecordRelation, RelationGroup } from "@/lib/heritage-record";

interface ConnectionsProps {
  relations: RecordRelation[];
  groups?: RelationGroup[];
  recordId?: string;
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
 * Targets with a page link to it; others are plain text.
 */
export function Connections({ relations, groups = [], recordId }: ConnectionsProps) {
  return (
    <div className="space-y-6">
      {groupRelations(relations).map((g) => (
        <ConnectionGroup
          key={g.label}
          label={g.label}
          items={g.items}
          recordId={recordId}
          groups={groups.filter((x) => x.label === g.label)}
        />
      ))}
    </div>
  );
}
