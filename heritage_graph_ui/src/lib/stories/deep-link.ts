/** `/stories/<slug>?ch=2&s=4`: 1-based in the URL, 0-based everywhere else. */

export interface DeepLink {
  chapter: number;
  sentence: number;
  autoplay: boolean;
}

function positive(v: string | string[] | undefined): number {
  const raw = Array.isArray(v) ? v[0] : v;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 && n < 10_000 ? n : 1;
}

export function parseDeepLink(q: { ch?: string | string[]; s?: string | string[]; autoplay?: string | string[] }): DeepLink {
  const auto = Array.isArray(q.autoplay) ? q.autoplay[0] : q.autoplay;
  return { chapter: positive(q.ch) - 1, sentence: positive(q.s) - 1, autoplay: auto === '1' };
}

export function buildDeepLink(slug: string, chapter: number, sentence: number): string {
  return `/stories/${encodeURIComponent(slug)}?ch=${chapter + 1}&s=${sentence + 1}`;
}
