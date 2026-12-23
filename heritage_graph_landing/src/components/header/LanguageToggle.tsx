"use client";

import type { RecordLanguage } from "@/lib/header-search";
import { setLanguage } from "@/lib/language-store";
import { useLanguage } from "@/lib/use-language";
import { useT } from "@/lib/use-t";

const OPTIONS: { key: RecordLanguage; label: string }[] = [
  { key: "en", label: "EN" },
  { key: "tr", label: "Türkçe" },
  { key: "ne", label: "नेपाली" },
];

/**
 * Chooses the language. Türkçe switches the interface and record names to
 * Turkish; नेपाली keeps the interface English and emphasises Nepali record names.
 */
export function LanguageToggle() {
  const current = useLanguage();
  const t = useT("common");
  return (
    <div role="group" aria-label={t("languageGroup")} className="inline-flex h-11 border text-xs">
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
