import type { RecordLanguage } from "./header-search";

const KEY = "hg.lang";
const listeners = new Set<() => void>();

export function getLanguage(): RecordLanguage {
  try {
    const stored = localStorage.getItem(KEY);
    return stored === "ne" || stored === "tr" ? stored : "en";
  } catch {
    return "en";
  }
}

/** The interface language a choice implies: Turkish for "tr", English otherwise. */
export function interfaceLocaleOf(lang: RecordLanguage): "en" | "tr" {
  return lang === "tr" ? "tr" : "en";
}

export function setLanguage(lang: RecordLanguage): void {
  try {
    localStorage.setItem(KEY, lang);
  } catch {
    // Storage unavailable: the choice lasts only for this render.
  }
  listeners.forEach((l) => l());
}

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === KEY) listener();
  };
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

export function getServerLanguage(): RecordLanguage {
  return "en";
}
