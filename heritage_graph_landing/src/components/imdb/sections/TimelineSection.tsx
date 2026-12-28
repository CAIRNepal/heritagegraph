"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { HgIcon, type HgIconName } from "@/components/hg-icon";
import type { TimelineEra, TimelineEvent } from "@/lib/heritage-record";
import { stepIndex } from "@/lib/evidence";
import { useT } from "@/lib/use-t";
import { cn } from "@/lib/utils";

/** The icon for each sort of dated event. */
const EVENT_ICON: Record<string, HgIconName> = {
  production: "craft",
  consecration: "consecration",
  enshrinement: "enshrinement",
  transfer_of_custody: "custody-transfer",
};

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

  /** An event dated at one end only says which end, in the reader's language. */
  function dateLine(e: TimelineEvent): string {
    if (e.earliest && !e.latest) return t("timeline.orLater", { date: e.earliest });
    if (e.latest && !e.earliest) return t("timeline.by", { date: e.latest });
    return e.date || t("timeline.undated");
  }

  function summaryLine(e: TimelineEvent): string {
    if (e.here === undefined) return e.summary;
    return e.here ? t("timeline.atThisPlace", { what: e.here }) : t("timeline.here");
  }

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
        className="flex flex-wrap gap-px border bg-border"
      >
        {era.events.map((e, i) => (
          <li key={`${i}-${e.title}`} className="min-w-0 grow basis-full bg-background p-4 sm:basis-[calc(33.333%-1px)]">
            <p className="flex items-start gap-2 font-sans text-lg">
              {e.type && EVENT_ICON[e.type] && (
                <HgIcon name={EVENT_ICON[e.type]} size={20} className="mt-1 shrink-0 text-primary" />
              )}
              <span className="min-w-0">{e.title}</span>
            </p>
            <p className="text-xs text-muted-foreground">{dateLine(e)}</p>
            <p className="mt-2 text-sm text-muted-foreground">{summaryLine(e)}</p>
            {e.parts && e.parts.length > 0 && (
              <dl className="mt-2 space-y-1 border-t pt-2 text-sm">
                {e.parts.map((p) => (
                  <div key={`${p.role}-${p.name}`} className="flex flex-wrap gap-x-2">
                    <dt className="text-muted-foreground">{p.role}</dt>
                    <dd className="min-w-0 break-words">
                      {p.slug ? (
                        <Link href={`/heritage/${p.slug}`} className="underline underline-offset-4">
                          {p.name}
                        </Link>
                      ) : (
                        p.name
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
