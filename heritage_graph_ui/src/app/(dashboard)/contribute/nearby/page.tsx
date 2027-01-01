"use client";

import { useTranslations } from "next-intl";

import { AidPage } from "@/components/contribute/aids/common";
import { NearbyList } from "@/components/contribute/aids/nearby-list";

export default function Page() {
  const t = useTranslations("contributeAids.pages.nearby");
  return (
    <AidPage icon="map" title={t("title")} intro={t("intro")}>
      <NearbyList />
    </AidPage>
  );
}
