'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useState } from 'react';

export const PAGE_SIZES = [10, 20, 50, 100] as const;

interface ListStateOptions<F extends Record<string, string>> {
  /** Rows per page until the reader picks another size. */
  pageSize?: number;
  /** Sizes the reader may pick; the API may cap lower than 100. */
  pageSizes?: readonly number[];
  /** Filter names with their default values. A default is left out of the URL. */
  filters?: F;
  /** Needed when one page shows two lists, so each keeps its own page number. */
  prefix?: string;
}

export interface ListState<F extends Record<string, string>> {
  page: number;
  pageSize: number;
  pageSizes: readonly number[];
  filters: F;
  setPage: (page: number, options?: { replace?: boolean }) => void;
  setPageSize: (size: number) => void;
  /** Change filters and go back to page 1 in the same step. */
  setFilters: (patch: Partial<F>) => void;
}

const readInt = (raw: string | null | undefined) => {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * Page number, page size and filters of a list, kept in the URL so back,
 * reload and shared links work. Changing a filter or the page size resets the
 * page in the same URL update, so a list never asks for page 7 of new results.
 */
export function useListState<F extends Record<string, string> = Record<never, string>>(
  options: ListStateOptions<F> = {},
): ListState<F> {
  const searchParams = useSearchParams();
  const { prefix, pageSize: defaultSize = 20, pageSizes = PAGE_SIZES } = options;
  // Defaults are fixed for the life of the list, so callers may pass a literal.
  const [defaults] = useState<F>(() => options.filters ?? ({} as F));
  const key = useCallback((name: string) => (prefix ? `${prefix}_${name}` : name), [prefix]);

  const query = searchParams?.toString() ?? '';
  const filters = useMemo(() => {
    const sp = new URLSearchParams(query);
    const out: Record<string, string> = {};
    for (const [name, fallback] of Object.entries(defaults)) out[name] = sp.get(key(name)) ?? fallback;
    return out as F;
  }, [query, defaults, key]);

  const page = readInt(searchParams?.get(key('page'))) ?? 1;
  const asked = readInt(searchParams?.get(key('size')));
  const pageSize = asked && pageSizes.includes(asked) ? asked : defaultSize;

  const write = useCallback(
    (patch: Record<string, string | null>, replace: boolean) => {
      const sp = new URLSearchParams(window.location.search);
      for (const [name, value] of Object.entries(patch)) {
        if (value === null) sp.delete(key(name));
        else sp.set(key(name), value);
      }
      const qs = sp.toString();
      const url = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
      // Next.js keeps useSearchParams in step with the History API; no server round trip.
      if (replace) window.history.replaceState(null, '', url);
      else window.history.pushState(null, '', url);
    },
    [key],
  );

  const setPage = useCallback<ListState<F>['setPage']>(
    (next, opts) => write({ page: next > 1 ? String(next) : null }, opts?.replace ?? false),
    [write],
  );
  const setPageSize = useCallback(
    (size: number) => write({ size: size === defaultSize ? null : String(size), page: null }, true),
    [write, defaultSize],
  );
  const setFilters = useCallback(
    (patch: Partial<F>) => {
      const next: Record<string, string | null> = { page: null };
      for (const [name, value] of Object.entries(patch)) {
        next[name] = value === undefined || value === defaults[name] ? null : String(value);
      }
      write(next, true);
    },
    [write, defaults],
  );

  return { page, pageSize, pageSizes, filters, setPage, setPageSize, setFilters };
}
