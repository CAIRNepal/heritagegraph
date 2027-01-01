"use client";

import { useTranslations } from "next-intl";

import { AgreementPanel } from "./agreement-panel";
import type { AidProps } from "./aid-panel";
import { CalendarPanel } from "./calendar-panel";
import { ChangesPanel } from "./changes-panel";
import { ConflictsPanel } from "./conflicts-panel";
import { DecisionGuide } from "./decision-guide";
import { DossierPanel } from "./dossier-panel";
import { DuplicatesPanel } from "./duplicates-panel";
import { PrecedentsPanel } from "./precedents-panel";
import { SensitivityBanner } from "./sensitivity-banner";
import { SessionPanel } from "./session-panel";
import { SourcePanel } from "./source-panel";

/** Read-only help beside a review. Nothing here chooses or fills in a verdict. */
export function ReviewAids({ entityId }: AidProps) {
  const t = useTranslations("reviewAids");
  return (
    <div className="space-y-4">
      <h2 className="sr-only">{t("title")}</h2>
      <SensitivityBanner key={`sensitivity-${entityId}`} entityId={entityId} />
      <div key={entityId} className="gap-4 lg:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid">
        <ChangesPanel entityId={entityId} />
        <SourcePanel entityId={entityId} />
        <ConflictsPanel entityId={entityId} />
        <DuplicatesPanel entityId={entityId} />
        <CalendarPanel entityId={entityId} />
        <PrecedentsPanel entityId={entityId} />
        <DossierPanel entityId={entityId} />
        <SessionPanel entityId={entityId} />
        <DecisionGuide />
        <AgreementPanel entityId={entityId} />
      </div>
    </div>
  );
}
