"use client";

import { useRef, useState } from "react";

import type { TimelineEra } from "@/lib/heritage-record";
import { stepIndex } from "@/lib/evidence";
import { useT } from "@/lib/use-t";
import { cn } from "@/lib/utils";

interface TimelineSectionProps {
  eras: TimelineEra[];
}

/** Era tabs (WAI-ARIA tabs pattern) over event cards. */
export function TimelineSection({ eras }: TimelineSectionProps) {
  const t = useT("recordSections");
  const populated = eras.filter((e) => e.events.length > 0);
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  if (populated.length === 0) return null;
  const era = populated[Math.min(active, populated.length - 1)];

  function onKeyDown(e: React.KeyboardEvent) {
    const delta = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const jump = e.key === "Home" ? 0 : e.key === "End" ? populated.length - 1 : null;
    if (!delta && jump === null) return;
    e.preventDefault();
    const next = jump ?? stepIndex(active, delta, populated.length);
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label={t("timeline.eras")} onKeyDown={onKeyDown} className="flex flex-wrap gap-2">
        {populated.map((e, i) => (
          <button
            key={e.label}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`era-tab-${i}`}
            aria-selected={i === active}
            aria-controls="era-panel"
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            className={cn(
              "label-caps border px-4 py-2",
              i === active ? "bg-primary-fill text-primary-fill-foreground" : "hover:underline",
            )}
          >
            {e.label}
          </button>
        ))}
      </div>
      <ol
        role="tabpanel"
        id="era-panel"
        aria-labelledby={`era-tab-${active}`}
        className="grid gap-px border bg-border sm:grid-cols-3"
      >
        {era.events.map((e) => (
          <li key={e.title} className="bg-background p-4">
            <p className="font-sans text-lg">{e.title}</p>
            <p className="text-xs text-muted-foreground">{e.date}</p>
            <p className="mt-2 text-sm text-muted-foreground">{e.summary}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}
