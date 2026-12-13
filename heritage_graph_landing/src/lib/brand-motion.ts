/**
 * Replay the brand mark motion (BrandMark `animated`) inside `root`, e.g. from a
 * logo link"s pointerenter or focus. The animations use fill-mode `backwards`, so
 * the mark returns to its plain drawing when they end; replaying re-adds the class
 * after a reflow. Ignored while a play is still running (the sequence lasts about
 * 4.2s) and under reduced motion, where the CSS sets no animation.
 */
const SEQUENCE_MS = 4300;

export function replayBrandMotion(root: Element | null) {
  const mark = root?.querySelector<SVGElement>(".hg-mark-play");
  if (!mark) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const now = performance.now();
  const started = Number(mark.dataset.hgPlayedAt ?? -Infinity);
  if (now - started < SEQUENCE_MS) return;
  mark.dataset.hgPlayedAt = String(now);
  mark.classList.remove("hg-mark-play");
  void mark.getBoundingClientRect();
  mark.classList.add("hg-mark-play");
}
