"use client";

import { useT } from "@/lib/use-t";
import type { SensitivityNote, SensitivitySeverity } from "@/lib/heritage-record";
import { cn } from "@/lib/utils";

const SEVERITY_STYLE: Record<SensitivitySeverity, string> = {
  info: "border-l-border",
  caution: "border-l-accent",
  high: "border-l-error",
};

const SEVERITY_LABEL_KEY: Record<SensitivitySeverity, string> = {
  info: "info",
  caution: "caution",
  high: "high",
};

interface SensitivityNotesProps {
  notes: SensitivityNote[];
}

/** Expandable rows (native disclosure) with a visible severity marker. */
export function SensitivityNotes({ notes }: SensitivityNotesProps) {
  const t = useT("recordSections");
  return (
    <div className="space-y-3">
      {notes.map((n) => (
        <details
          key={n.title}
          data-severity={n.severity}
          className={cn("border border-l-4 bg-surface-low p-4", SEVERITY_STYLE[n.severity])}
        >
          <summary className="cursor-pointer font-serif text-lg">
            <span className="label-caps mr-2 text-muted-foreground">{t(`sensitivity.${SEVERITY_LABEL_KEY[n.severity]}`)}</span>
            {n.title}
          </summary>
          <p className="mt-2 text-sm text-muted-foreground">{n.body}</p>
        </details>
      ))}
    </div>
  );
}
