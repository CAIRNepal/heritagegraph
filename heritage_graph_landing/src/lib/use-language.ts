"use client";

import { useSyncExternalStore } from "react";

import type { RecordLanguage } from "@/lib/header-search";
import { getLanguage, getServerLanguage, subscribeLanguage } from "@/lib/language-store";

/** Which record name (English or Nepali) is emphasised. */
export function useLanguage(): RecordLanguage {
  return useSyncExternalStore(subscribeLanguage, getLanguage, getServerLanguage);
}
