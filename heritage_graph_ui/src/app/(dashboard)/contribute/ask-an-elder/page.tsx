"use client";

import { useTranslations } from "next-intl";

import { AidPage } from "@/components/contribute/aids/common";
import { ElderSheet } from "@/components/contribute/aids/elder-sheet";

export default function Page() {
  const t = useTranslations("contributeAids.pages.elder");
  return (
    <AidPage icon="community" title={t("title")} intro={t("intro")}>
      <ElderSheet />
    </AidPage>
  );
}
