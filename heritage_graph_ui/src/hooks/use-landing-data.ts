'use client';

import { useEffect, useState } from 'react';

import type { LoadState } from '@/lib/landing-api';

/** Runs `load` once on mount and reports loading / error / ready. */
export function useLandingData<T>(load: () => Promise<T>): LoadState<T> {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    load().then(
      (data) => live && setState({ status: 'ready', data }),
      () => live && setState({ status: 'error' }),
    );
    return () => {
      live = false;
    };
    // `load` is a stable module-level function.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return state;
}
