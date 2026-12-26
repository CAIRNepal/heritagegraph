export type PageSlot = number | 'gap';

/**
 * The page numbers a pager shows: always the first and last page, the current
 * page with `siblings` on each side, and a gap where pages are skipped. A gap
 * never stands in for a single page; that page is shown instead.
 */
export function pageWindow(page: number, pages: number, siblings = 1): PageSlot[] {
  const total = Math.max(1, Math.floor(pages));
  const current = Math.min(Math.max(1, Math.floor(page)), total);
  // first + last + current + siblings + two gaps
  if (total <= 5 + 2 * siblings) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  let start = Math.max(2, current - siblings);
  let end = Math.min(total - 1, current + siblings);
  // Keep the window the same width near either end, so the pager does not jump.
  const span = 2 * siblings + 2;
  if (current - siblings <= 3) {
    start = 2;
    end = 1 + span;
  } else if (current + siblings >= total - 2) {
    end = total - 1;
    start = total - span;
  }
  const slots: PageSlot[] = [1];
  if (start > 2) slots.push('gap');
  for (let p = start; p <= end; p += 1) slots.push(p);
  if (end < total - 1) slots.push('gap');
  slots.push(total);
  return slots;
}
