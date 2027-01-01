"use client";

import { IconUsers } from "@tabler/icons-react";
import { useTranslations } from "next-intl";

import { AidPanel, type AidProps } from "./aid-panel";
import type { AgreementAid } from "./types";

export function AgreementPanel({ entityId }: AidProps) {
  const t = useTranslations("reviewAids.agreement");
  return (
    <AidPanel<AgreementAid> entityId={entityId} aid="agreement" title={t("title")} icon={IconUsers}>
      {(data) => (
        <div className="space-y-2">
          <p className="flex flex-wrap items-baseline gap-3">
            <span className="font-serif text-3xl font-semibold tabular-nums">{data.percent}%</span>
            <span>{t("observed", { agreed: data.agreed, sample: data.sample })}</span>
          </p>
          <p className="text-xs text-muted-foreground">{t("caveat")}</p>
        </div>
      )}
    </AidPanel>
  );
}
