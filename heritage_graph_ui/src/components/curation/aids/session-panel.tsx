"use client";

import { IconClockHour4 } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import Link from "next/link";

import { AidPanel, type AidProps } from "./aid-panel";
import type { SessionAid } from "./types";

export function SessionPanel({ entityId }: AidProps) {
  const t = useTranslations("reviewAids.session");
  return (
    <AidPanel<SessionAid>
      entityId={entityId}
      aid="session"
      title={t("title")}
      hint={t("hint")}
      icon={IconClockHour4}
    >
      {(data) => (
        <div className="space-y-2">
          <p className="text-muted-foreground">
            {data.basis === "source"
              ? t("bySource")
              : t("byType", { type: data.record_type ?? "" })}
          </p>
          <ol className="divide-y divide-border">
            {data.records.map((r, index) => (
              <li key={r.entity_id} className="flex items-baseline gap-3 py-1.5">
                <span className="w-4 shrink-0 text-xs tabular-nums text-muted-foreground">
                  {index + 1}
                </span>
                <Link
                  href={`/curation/review/${r.entity_id}`}
                  className="min-w-0 flex-1 text-primary underline underline-offset-4"
                >
                  {r.name}
                </Link>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t("waiting", { days: r.days_waiting })}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </AidPanel>
  );
}
