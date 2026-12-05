/** Pure helpers for the record page evidence and media sections. */

export function partitionGallery<T>(items: T[], limit: number): { visible: T[]; hiddenCount: number } {
  return { visible: items.slice(0, limit), hiddenCount: Math.max(0, items.length - limit) };
}

/** Moves an index by delta within a list of `length`, wrapping at both ends. */
export function stepIndex(index: number, delta: number, length: number): number {
  return (((index + delta) % length) + length) % length;
}

export function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value));
}
