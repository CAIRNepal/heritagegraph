"use client";

import { useTranslations } from "next-intl";

import { AidPage } from "@/components/contribute/aids/common";
import { StatementView } from "@/components/contribute/aids/statement-view";

export default function Page() {
  const t = useTranslations("contributeAids.pages.statement");
  return (
    <AidPage icon="provenance" title={t("title")} intro={t("intro")}>
      <StatementView />
    </AidPage>
  );
}
