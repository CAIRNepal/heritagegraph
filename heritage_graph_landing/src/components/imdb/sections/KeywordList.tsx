"use client";

import { useT } from "@/lib/use-t";

interface KeywordListProps {
  keywords: string[];
}

/** The essay's keywords as a labelled list. The label is chrome, the keywords are record data. */
export function KeywordList({ keywords }: KeywordListProps) {
  const t = useT("recordSections");
  return (
    <ul className="flex flex-wrap gap-2" aria-label={t("context.keywords")}>
      {keywords.map((k) => (
        <li key={k} className="border px-3 py-1 text-sm">
          {k}
        </li>
      ))}
    </ul>
  );
}
