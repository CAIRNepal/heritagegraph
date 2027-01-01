"use client";

import { useTranslations } from "next-intl";

import { AidPage } from "@/components/contribute/aids/common";
import { GapsList } from "@/components/contribute/aids/gaps-list";

export default function Page() {
  const t = useTranslations("contributeAids.pages.gaps");
  return (
    <AidPage icon="search" title={t("title")} intro={t("intro")}>
      <GapsList />
    </AidPage>
  );
}
