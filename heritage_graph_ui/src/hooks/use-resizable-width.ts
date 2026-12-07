'use client';

import { useCallback, useEffect, useState } from 'react';

/** A px width the user can change, remembered per browser. Falls back to `initial` if storage is unavailable or invalid. */
export function useResizableWidth(storageKey: string, initial: number, min: number, max: number) {
  const [width, setWidth] = useState(initial);

  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(storageKey));
      if (Number.isFinite(saved) && saved >= min && saved <= max) setWidth(saved);
    } catch {
      /* storage blocked: keep the default */
    }
  }, [storageKey, min, max]);

  const update = useCallback(
    (next: number) => {
      setWidth(next);
      try {
        window.localStorage.setItem(storageKey, String(next));
      } catch {
        /* not persisted */
      }
    },
    [storageKey],
  );

  const reset = useCallback(() => {
    setWidth(initial);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      /* ignore */
    }
  }, [initial, storageKey]);

  return { width, setWidth: update, reset };
}
