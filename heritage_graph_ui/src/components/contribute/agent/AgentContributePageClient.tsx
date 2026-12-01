"use client";

import { useTranslations } from "next-intl";
import { InstallSection } from "./InstallSection";
import {
  PlatformProcessSection,
  PrerequisitesSection,
  QualityGatesSection,
  WorkflowSection,
} from "./GuideSections";
import { BundleUploadForm } from "./BundleUploadForm";

export function AgentContributePageClient() {
  const t = useTranslations("agentContribute");
  return (
    <div className="mx-auto max-w-3xl space-y-10 px-1 pb-10 sm:px-0">
      <header className="space-y-2 pt-1">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{t("title")}</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {t("intro")}
        </p>
        <p className="text-sm text-muted-foreground">{t("skillNote")}</p>
      </header>
      <PrerequisitesSection />
      <InstallSection />
      <WorkflowSection />
      <QualityGatesSection />
      <PlatformProcessSection />
      <BundleUploadForm />
    </div>
  );
}
