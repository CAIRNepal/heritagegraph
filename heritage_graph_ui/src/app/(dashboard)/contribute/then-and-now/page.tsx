"use client";

import { Suspense } from "react";
import { useTranslations } from "next-intl";

import { AidPage } from "@/components/contribute/aids/common";
import { ThenAndNow } from "@/components/contribute/aids/then-and-now";

export default function Page() {
  const t = useTranslations("contributeAids.pages.thenNow");
  return (
    <AidPage icon="history" title={t("title")} intro={t("intro")}>
      <Suspense>
        <ThenAndNow />
      </Suspense>
    </AidPage>
  );
}
