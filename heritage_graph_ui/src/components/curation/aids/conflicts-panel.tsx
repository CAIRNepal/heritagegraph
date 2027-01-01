"use client";

import { IconScale } from "@tabler/icons-react";
import { useTranslations } from "next-intl";

import { AidPanel, AidTag, type AidProps } from "./aid-panel";
import type { ConflictsAid } from "./types";

const STATUSES = ["pending", "accepted", "disputed", "superseded"];

export function ConflictsPanel({ entityId }: AidProps) {
  const t = useTranslations("reviewAids.conflicts");
  const statuses = useTranslations("reviewAids.claimStatus");
  const cell = "block py-1 align-top sm:table-cell sm:p-2";

  return (
    <AidPanel<ConflictsAid>
      entityId={entityId}
      aid="conflicts"
      title={t("title")}
      hint={t("hint")}
      icon={IconScale}
      className="[column-span:all]"
    >
      {(data) => (
        <div className="space-y-4">
          {data.groups.map((group) => (
            <div key={group.property}>
              <h4 className="mb-1 font-medium">{group.label}</h4>
              <table className="block w-full border border-border sm:table">
                <thead className="sr-only sm:not-sr-only sm:table-header-group">
                  <tr className="border-b border-border bg-muted/50 text-left text-xs text-muted-foreground">
                    {(["value", "source", "tier", "confidence"] as const).map((key) => (
                      <th key={key} className="p-2 font-medium">
                        {t(key)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="block sm:table-row-group">
                  {group.claims.map((claim) => (
                    <tr
                      key={claim.id}
                      className="block border-b border-border p-2 last:border-0 sm:table-row sm:p-0"
                    >
                      <td className={cell}>
                        <span className="mr-2 font-medium">{claim.value || t("hidden")}</span>
                        {claim.proposed ? (
                          <AidTag tone="warning">{t("proposed")}</AidTag>
                        ) : STATUSES.includes(claim.status) ? (
                          <AidTag>{statuses(claim.status)}</AidTag>
                        ) : null}
                      </td>
                      <td className={cell}>
                        {claim.source || t("noSource")}
                        {claim.source_kind ? (
                          <span className="block text-xs text-muted-foreground">
                            {claim.source_kind}
                          </span>
                        ) : null}
                      </td>
                      <td className={cell}>
                        <span className="text-muted-foreground sm:hidden">{t("tier")}: </span>
                        {claim.tier ?? t("unranked")}
                      </td>
                      <td className={cell}>
                        <span className="text-muted-foreground sm:hidden">{t("confidence")}: </span>
                        {claim.confidence || t("unstated")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </AidPanel>
  );
}
