"use client";

import { IconGavel } from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";

import { AidPanel, AidTag, type AidProps } from "./aid-panel";
import type { PrecedentsAid } from "./types";

export function PrecedentsPanel({ entityId }: AidProps) {
  const t = useTranslations("reviewAids.precedents");
  const verdicts = useTranslations("reviewAids.verdicts");
  const format = useFormatter();
  return (
    <AidPanel<PrecedentsAid>
      entityId={entityId}
      aid="precedents"
      title={t("title")}
      hint={t("hint")}
      icon={IconGavel}
    >
      {(data) => (
        <div className="space-y-3">
          <p className="text-muted-foreground">
            {t("tally", { total: data.total, type: data.record_type ?? "" })}
          </p>
          <div className="flex flex-wrap gap-1">
            {Object.entries(data.tally).map(([verdict, count]) => (
              <AidTag key={verdict}>
                {verdicts(verdict)}: {count}
              </AidTag>
            ))}
          </div>
          <ul className="divide-y divide-border">
            {data.decisions.map((d) => (
              <li key={d.id} className="space-y-1 py-2 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link
                    href={`/curation/review/${d.entity_id}`}
                    target="_blank"
                    className="font-medium text-primary underline underline-offset-4"
                  >
                    {d.name}
                  </Link>
                  <AidTag>{verdicts(d.verdict)}</AidTag>
                </div>
                <p className="text-xs text-muted-foreground">
                  @{d.reviewer} ·{" "}
                  {format.dateTime(new Date(d.decided_at), { dateStyle: "medium" })} ·{" "}
                  {d.shared.map((key) => t(`shared.${key}`)).join(", ")}
                </p>
                {d.feedback ? <p>{d.feedback}</p> : null}
                {d.reconciliation_note ? (
                  <p className="text-muted-foreground">{d.reconciliation_note}</p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      )}
    </AidPanel>
  );
}
