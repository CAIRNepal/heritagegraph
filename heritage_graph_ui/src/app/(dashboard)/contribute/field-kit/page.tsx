"use client";

import { useTranslations } from "next-intl";

import { AidPage } from "@/components/contribute/aids/common";
import { FieldKit } from "@/components/contribute/aids/field-kit";

export default function Page() {
  const t = useTranslations("contributeAids.pages.kit");
  return (
    <AidPage icon="contribute" title={t("title")} intro={t("intro")} backToKit={false}>
      <FieldKit />
    </AidPage>
  );
}
