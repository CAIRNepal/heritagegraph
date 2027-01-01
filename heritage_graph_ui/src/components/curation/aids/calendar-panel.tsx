"use client";

import { IconAlertTriangle } from "@tabler/icons-react";
import { useTranslations } from "next-intl";

import { HgIcon } from "@/components/hg-icon";

import { AidPanel, type AidProps } from "./aid-panel";
import type { CalendarAid } from "./types";

const CALENDARS = ["ad", "bs", "ns"] as const;

function CalendarIcon({ className }: { className?: string }) {
  return <HgIcon name="calendar" className={className} />;
}

export function formatYears([low, high]: [number, number], bce: string): string {
  const one = (year: number) => (year <= 0 ? `${Math.abs(year)} ${bce}` : String(year));
  return low === high ? one(low) : `${one(low)}–${one(high)}`;
}

export function CalendarPanel({ entityId }: AidProps) {
  const t = useTranslations("reviewAids.calendar");
  return (
    <AidPanel<CalendarAid>
      entityId={entityId}
      aid="calendar"
      title={t("title")}
      hint={t("hint")}
      icon={CalendarIcon as never}
    >
      {(data) => (
        <div className="space-y-3">
          {data.warnings.map((warning, index) => (
            <p
              key={`${warning.code}-${index}`}
              role="alert"
              className="flex gap-2 border border-warning/50 bg-warning-soft p-2 text-warning-on-soft"
            >
              <IconAlertTriangle className="size-4 shrink-0" aria-hidden />
              {t(`warnings.${warning.code}`, { field: warning.field ?? "" })}
            </p>
          ))}
          {data.dates.map((row) => (
            <div key={row.key} className="border border-border p-3">
              <p className="text-xs text-muted-foreground">{row.label}</p>
              <p className="font-medium">{row.original}</p>
              {row.equivalents ? (
                <>
                  <dl className="mt-2 grid grid-cols-3 gap-2 tabular-nums">
                    {CALENDARS.map((calendar) => (
                      <div key={calendar} className="border-t border-border pt-1">
                        <dt className="text-xs text-muted-foreground">{t(`names.${calendar}`)}</dt>
                        <dd>{formatYears(row.equivalents![calendar], t("bce"))}</dd>
                      </div>
                    ))}
                  </dl>
                  {row.assumed ? (
                    <p className="mt-1 text-xs text-muted-foreground">{t("assumed")}</p>
                  ) : null}
                  {row.approximate ? (
                    <p className="mt-1 text-xs text-muted-foreground">{t("approximate")}</p>
                  ) : null}
                </>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">{t("unread")}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </AidPanel>
  );
}
