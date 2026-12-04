"use client";

import type { RecordLanguage } from "@/lib/header-search";
import { setLanguage } from "@/lib/language-store";
import { useLanguage } from "@/lib/use-language";

const OPTIONS: { key: RecordLanguage; label: string }[] = [
  { key: "en", label: "EN" },
  { key: "ne", label: "नेपाली" },
];

/** Chooses which record name is emphasised. The interface itself stays English. */
export function LanguageToggle() {
  const current = useLanguage();
  return (
    <div role="group" aria-label="Record name language" className="inline-flex h-11 border text-xs">
      {OPTIONS.map((o) => (
        <button
          key={o.key}
          type="button"
          lang={o.key}
          aria-pressed={current === o.key}
          onClick={() => setLanguage(o.key)}
          className={
            current === o.key
              ? "bg-foreground px-3 text-background"
              : "px-3 hover:underline"
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
