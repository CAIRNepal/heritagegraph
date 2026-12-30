/**
 * The licence of the record on screen, for the footer. The footer lives in the root layout and
 * cannot be handed a page's data, so the record page announces it here while it is shown.
 */

"use client";

import { useEffect, useSyncExternalStore } from "react";

import type { DataLicence } from "@/lib/heritage-record";

let current: DataLicence | undefined;
const listeners = new Set<() => void>();

function set(next: DataLicence | undefined) {
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePageLicence(): DataLicence | undefined {
  return useSyncExternalStore(subscribe, () => current, () => undefined);
}

export function PageLicence({ name, url }: DataLicence) {
  useEffect(() => {
    const mine = { name, url };
    set(mine);
    return () => {
      // A page that has already replaced this one keeps its own.
      if (current === mine) set(undefined);
    };
  }, [name, url]);
  return null;
}
