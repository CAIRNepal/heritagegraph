"use client";

import { useTranslations } from "next-intl";

import { AidPage } from "@/components/contribute/aids/common";
import { OfflineCapture } from "@/components/contribute/aids/offline-capture";

export default function Page() {
  const t = useTranslations("contributeAids.pages.offline");
  return (
    <AidPage icon="download" title={t("title")} intro={t("intro")}>
      <OfflineCapture />
    </AidPage>
  );
}
