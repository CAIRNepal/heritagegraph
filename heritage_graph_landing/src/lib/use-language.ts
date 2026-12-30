"use client";

import { useSyncExternalStore } from "react";

import type { RecordLanguage } from "@/lib/header-search";
import { getLanguage, getServerLanguage, subscribeLanguage } from "@/lib/language-store";

/** The visitor's language: interface language and the record name that is emphasised. */
export function useLanguage(): RecordLanguage {
  return useSyncExternalStore(subscribeLanguage, getLanguage, getServerLanguage);
}
