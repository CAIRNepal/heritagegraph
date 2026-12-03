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
    <div role="group" aria-label="Record name language" className="inline-flex border text-xs">
      {OPTIONS.map((o) => (
        <button
          key={o.key}
          type="button"
          lang={o.key}
          aria-pressed={current === o.key}
          onClick={() => setLanguage(o.key)}
          className={
            current === o.key
              ? "bg-foreground px-2 py-1.5 text-background"
              : "px-2 py-1.5 hover:text-accent"
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
