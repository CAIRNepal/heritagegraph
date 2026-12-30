'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface ListPage<T> {
  results: T[];
  count: number;
}

export interface PagedList<T> {
  /** Null until the first page arrives. */
  rows: T[] | null;
  /** The server's total, never the length of the loaded page. */
  total: number;
  loading: boolean;
  error: unknown;
  reload: () => Promise<void>;
  setRows: React.Dispatch<React.SetStateAction<T[] | null>>;
}

/** Accept both a paginated body and a plain array from an endpoint. */
export function toListPage<T>(body: T[] | { results?: T[]; count?: number | null }): ListPage<T> {
  if (Array.isArray(body)) return { results: body, count: body.length };
  const results = body.results ?? [];
  return { results, count: body.count ?? results.length };
}

/**
 * Load one page of a list from the server. Pass a memoised loader, or null
 * while there is nothing to load yet. The previous page stays on screen while
 * the next one loads, and a slow answer never replaces a newer one.
 */
export function usePagedList<T>(load: (() => Promise<ListPage<T>>) | null): PagedList<T> {
  const [rows, setRows] = useState<T[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    if (!load) return;
    const id = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const page = await load();
      if (id !== latest.current) return;
      setRows(page.results);
      setTotal(page.count);
    } catch (err) {
      if (id === latest.current) setError(err);
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void reload();
    const ref = latest;
    return () => {
      ref.current += 1;
    };
  }, [reload]);

  return { rows, total, loading, error, reload, setRows };
}
