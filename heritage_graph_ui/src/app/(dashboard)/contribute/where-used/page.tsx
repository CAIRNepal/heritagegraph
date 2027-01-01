"use client";

import { useTranslations } from "next-intl";

import { AidPage } from "@/components/contribute/aids/common";
import { WhereUsed } from "@/components/contribute/aids/where-used";

export default function Page() {
  const t = useTranslations("contributeAids.pages.used");
  return (
    <AidPage icon="graph" title={t("title")} intro={t("intro")}>
      <WhereUsed />
    </AidPage>
  );
}
