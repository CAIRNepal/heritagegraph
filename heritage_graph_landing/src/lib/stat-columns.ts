/**
 * Cell width on wide screens for a band of `count` category cells: one row for up to six,
 * two rows beyond that. Whole class names, so Tailwind sees them.
 */
export function statColumns(count: number, from: "lg" | "xl" = "lg"): string {
  const wide = from === "lg";
  if (count <= 6) return wide ? "lg:basis-[calc(16.666%-1px)]" : "xl:basis-[calc(16.666%-1px)]";
  if (count <= 8) return wide ? "lg:basis-[calc(25%-1px)]" : "xl:basis-[calc(25%-1px)]";
  return wide ? "lg:basis-[calc(20%-1px)]" : "xl:basis-[calc(20%-1px)]";
}
