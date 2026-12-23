"use client";

import { contentLangProps } from "@/lib/languages";
import type { Narrative, TaggedText } from "@/lib/heritage-record";
import { useLanguage } from "@/lib/use-language";
import { useInterfaceLocale } from "@/lib/use-t";

interface RecordNarrativeProps {
  narrative: Narrative;
  /** `lead` is the first paragraph (the summary); `more` is everything after it. */
  part: "lead" | "more";
  className?: string;
}

/** The narrative in the visitor's language when a reviewed translation exists, else as written. */
export function pickNarrative(narrative: Narrative, locale: string): TaggedText[] {
  return narrative.byLanguage[locale] ?? narrative.own;
}

/**
 * Record text, read in the visitor's language. Each paragraph carries its own
 * `lang` and `dir`, so Ottoman text (right-to-left) sits correctly inside the
 * left-to-right page. Server-rendered as written; switches after hydration.
 */
export function RecordNarrative({ narrative, part, className }: RecordNarrativeProps) {
  useLanguage();
  const locale = useInterfaceLocale();
  const [lead, ...more] = pickNarrative(narrative, locale);
  const shown = part === "lead" ? (lead ? [lead] : []) : more;
  return (
    <>
      {shown.map((p) => (
        <p key={p.text.slice(0, 32)} className={className} {...contentLangProps(p.lang)}>
          {p.text}
        </p>
      ))}
    </>
  );
}
