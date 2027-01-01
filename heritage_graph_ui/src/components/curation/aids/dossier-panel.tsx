"use client";

import { IconFolders } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import Link from "next/link";

import { AidPanel, AidTag, type AidProps } from "./aid-panel";
import type { DossierAid } from "./types";

const RECORD_STATUSES = [
  "draft",
  "pending_review",
  "accepted",
  "rejected",
  "pending_revision",
  "merged",
  "superseded",
];
const CLAIM_STATUSES = ["pending", "accepted", "disputed", "superseded"];

export function DossierPanel({ entityId }: AidProps) {
  const t = useTranslations("reviewAids.dossier");
  const records = useTranslations("reviewAids.recordStatus");
  const claims = useTranslations("reviewAids.claimStatus");
  const recordStatus = (s: string) => (RECORD_STATUSES.includes(s) ? records(s) : s);
  const claimStatus = (s: string) => (CLAIM_STATUSES.includes(s) ? claims(s) : s);

  return (
    <AidPanel<DossierAid>
      entityId={entityId}
      aid="dossier"
      title={t("title")}
      hint={t("hint")}
      icon={IconFolders}
    >
      {(data) => (
        <div className="space-y-4">
          {data.records.length ? (
            <div className="space-y-2">
              <h4 className="font-medium">{t("records")}</h4>
              <div className="flex flex-wrap gap-1">
                {Object.entries(data.record_counts).map(([status, count]) => (
                  <AidTag key={status}>
                    {recordStatus(status)}: {count}
                  </AidTag>
                ))}
              </div>
              <ul className="divide-y divide-border">
                {data.records.map((r) => (
                  <li key={r.entity_id} className="flex flex-wrap justify-between gap-2 py-1.5">
                    <Link
                      href={`/curation/review/${r.entity_id}`}
                      target="_blank"
                      className="text-primary underline underline-offset-4"
                    >
                      {r.name}
                    </Link>
                    <span className="text-xs text-muted-foreground">{recordStatus(r.status)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {data.claims.length ? (
            <div className="space-y-2">
              <h4 className="font-medium">{t("claims")}</h4>
              <div className="flex flex-wrap gap-1">
                {Object.entries(data.claim_counts).map(([status, count]) => (
                  <AidTag key={status}>
                    {claimStatus(status)}: {count}
                  </AidTag>
                ))}
              </div>
              <ul className="divide-y divide-border">
                {data.claims.map((c) => (
                  <li key={c.id} className="py-1.5">
                    <span className="font-medium">{c.subject || t("hidden")}</span>
                    <span className="text-muted-foreground"> · {c.label}: </span>
                    {c.value || t("hidden")}
                    <span className="ml-2 text-xs text-muted-foreground">
                      {claimStatus(c.status)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </AidPanel>
  );
}
