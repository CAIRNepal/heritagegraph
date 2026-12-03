import type { ExistingSubject, ShaclViolation } from "./types";

/** `https://…/guthiType` or `rdfs:label` -> "Guthi type" / "Label". */
export function propertyLabel(path: string | null): string {
  if (!path) return "Record as a whole";
  const local = path.split(/[#/]/).filter(Boolean).pop() ?? path;
  const spaced = local
    .replace(/^[a-z]+:/, "")
    .replace(/[_-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

export interface ViolationGroup {
  focusNode: string;
  violations: ShaclViolation[];
}

/** Group violations by record (focus node), preserving first-seen order. */
export function groupViolations(violations: ShaclViolation[]): ViolationGroup[] {
  const groups = new Map<string, ViolationGroup>();
  for (const v of violations) {
    const key = v.focus_node ?? "(unnamed record)";
    const group = groups.get(key) ?? { focusNode: key, violations: [] };
    group.violations.push(v);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function existingSubjectIri(entry: ExistingSubject): string {
  if (typeof entry === "string") return entry;
  return String(entry.subject ?? entry.iri ?? JSON.stringify(entry));
}
