"use client";

import {
  IconArrowBackUp,
  IconCircleCheck,
  IconCircleX,
  IconListCheck,
  IconUpload,
} from "@tabler/icons-react";
import { useTranslations } from "next-intl";

import { AidFrame } from "./aid-panel";

const VERDICTS = [
  ["accept", IconCircleCheck],
  ["request_changes", IconArrowBackUp],
  ["reject", IconCircleX],
  ["escalate", IconUpload],
] as const;

/** Fixed text: it states what SubmitReviewDecisionView does, verdict by verdict. */
export function DecisionGuide() {
  const t = useTranslations("reviewAids.guide");
  const verdicts = useTranslations("reviewAids.verdicts");
  return (
    <AidFrame title={t("title")} hint={t("hint")} icon={IconListCheck}>
      <div className="divide-y divide-border">
        {VERDICTS.map(([verdict, VerdictIcon]) => (
          <details key={verdict} className="py-2 first:pt-0">
            <summary className="flex cursor-pointer items-center gap-2 font-medium">
              <VerdictIcon className="size-4 shrink-0 text-brand-teal dark:text-muted-foreground" aria-hidden />
              {verdicts(verdict)}
            </summary>
            <dl className="mt-2 space-y-2 pl-6">
              <div>
                <dt className="text-xs text-muted-foreground">{t("when")}</dt>
                <dd>{t(`${verdict}.when`)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{t("happens")}</dt>
                <dd>{t(`${verdict}.happens`)}</dd>
              </div>
            </dl>
          </details>
        ))}
      </div>
      <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">{t("fields")}</p>
    </AidFrame>
  );
}
