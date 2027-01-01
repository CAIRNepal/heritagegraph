"use client";

import { IconShieldHalfFilled } from "@tabler/icons-react";
import { useTranslations } from "next-intl";

import { useReviewAid } from "./use-review-aid";
import { AidPanel, type AidProps } from "./aid-panel";
import type { SensitivityAid } from "./types";

const CODES = [
  "record_type",
  "access_tier",
  "care_labels",
  "membership",
  "possibly_living",
  "source_tier",
  "flagged",
];

export function SensitivityBanner({ entityId }: AidProps) {
  const t = useTranslations("reviewAids.sensitivity");
  const { data, status } = useReviewAid<SensitivityAid>(entityId, "sensitivity");

  // Loading and failure use the ordinary panel; findings are a warning strip.
  if (status !== "ready" || !data) {
    return (
      <AidPanel<SensitivityAid>
        entityId={entityId}
        aid="sensitivity"
        title={t("title")}
        icon={IconShieldHalfFilled}
      >
        {() => null}
      </AidPanel>
    );
  }
  if (!data.show) return null;

  return (
    <section
      aria-label={t("title")}
      className="flex gap-3 border border-warning/50 bg-warning-soft p-4 text-sm text-warning-on-soft"
    >
      <IconShieldHalfFilled className="size-6 shrink-0" aria-hidden />
      <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
        <h3 className="font-serif text-xl font-semibold">{t("title")}</h3>
        <ul className="list-disc space-y-0.5 pl-4">
          {data.signals.map((signal) => (
            <li key={signal.code}>
              {CODES.includes(signal.code)
                ? t(`signals.${signal.code}`, { detail: signal.detail })
                : signal.code}
            </li>
          ))}
        </ul>
        <p className="text-xs">{data.two_reviewers ? t("twoReviewers") : t("advisory")}</p>
      </div>
    </section>
  );
}
