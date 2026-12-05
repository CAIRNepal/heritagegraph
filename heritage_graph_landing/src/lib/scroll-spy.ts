/** Picks the section to highlight: the earliest (in page order) that is visible. */
export function pickActiveSection(
  orderedIds: string[],
  visible: ReadonlySet<string>,
): string | undefined {
  return orderedIds.find((id) => visible.has(id)) ?? orderedIds[0];
}
