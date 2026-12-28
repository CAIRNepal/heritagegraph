import { ConnectionGroup } from "@/components/imdb/sections/ConnectionGroup";
import type { RecordRelation, RelationGroup } from "@/lib/heritage-record";

interface ConnectionsProps {
  relations: RecordRelation[];
  groups?: RelationGroup[];
  recordId?: string;
}

interface Section {
  key: string;
  label: string;
  items: RecordRelation[];
  groups: RelationGroup[];
  /** Records standing at this place: headed "Here", with their type when counted by it. */
  here?: { type: string };
}

/** The links from records that stand at this place. */
function standsHere(link: { predicate: string; direction: string }): boolean {
  return link.predicate === "has_current_location" && link.direction === "in";
}

/**
 * One block per label. At a place the backend also counts by type, and each type
 * gets its own block ("Here · Temple"), with its own count and paging.
 */
export function connectionSections(relations: RecordRelation[], groups: RelationGroup[]): Section[] {
  return groupRelations(relations).flatMap(({ label, items }) => {
    const mine = groups.filter((g) => g.label === label);
    const types = [...new Set(mine.flatMap((g) => (g.type ? [g.type] : [])))];
    const here = items.every(standsHere) && mine.every(standsHere);
    const at = (type: string) => (here ? { here: { type } } : {});
    if (types.length === 0) return [{ key: label, label, items, groups: mine, ...at("") }];
    const typed = types.map((type) => ({
      key: `${label}|${type}`,
      label: `${label} · ${type}`,
      items: items.filter((r) => r.target.classLabel === type),
      groups: mine.filter((g) => g.type === type),
      ...at(type),
    }));
    // What the typed blocks do not cover still belongs to the label.
    const rest = {
      key: label,
      label,
      items: items.filter((r) => !types.includes(r.target.classLabel)),
      groups: mine.filter((g) => !g.type),
      ...at(""),
    };
    return rest.items.length || rest.groups.length ? [...typed, rest] : typed;
  });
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
      {connectionSections(relations, groups).map((s) => (
        <ConnectionGroup key={s.key} label={s.label} here={s.here} items={s.items} recordId={recordId} groups={s.groups} />
      ))}
    </div>
  );
}
