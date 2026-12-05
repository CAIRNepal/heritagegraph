"use client";

import { useSyncExternalStore } from "react";

import { getServerSnapshot, getSnapshot, subscribe, type LocalSnapshot } from "@/lib/local-store";

/** Reactive view of saved, visited and recent slugs (empty during SSR). */
export function useLocalStore(): LocalSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
