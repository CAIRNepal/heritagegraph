import { isHeritageCategory, type HeritageCategory } from "./heritage-record";

export interface ExploreParams {
  category?: HeritageCategory;
  q: string;
  page: number;
}

const MAX_Q = 80;
// The backend refuses windows deeper than 600 rows; stay well inside it.
const MAX_PAGE = 25;

function first(v: string | string[] | undefined): string {
  return (Array.isArray(v) ? v[0] : v) ?? "";
}

/** Untrusted URL query -> safe explore parameters. Anything malformed falls back to a default. */
export function parseExploreParams(raw: Record<string, string | string[] | undefined>): ExploreParams {
  const category = first(raw.category);
  const page = Number.parseInt(first(raw.page), 10);
  return {
    category: isHeritageCategory(category) ? category : undefined,
    q: first(raw.q).trim().slice(0, MAX_Q),
    page: Number.isFinite(page) ? Math.min(Math.max(1, page), MAX_PAGE) : 1,
  };
}

export function buildExploreHref(p: Partial<ExploreParams>): string {
  const sp = new URLSearchParams();
  if (p.q) sp.set("q", p.q);
  if (p.category) sp.set("category", p.category);
  if (p.page && p.page > 1) sp.set("page", String(p.page));
  const qs = sp.toString();
  return qs ? `/explore?${qs}` : "/explore";
}
