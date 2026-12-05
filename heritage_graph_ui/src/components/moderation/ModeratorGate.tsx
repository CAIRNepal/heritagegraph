"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";

import { useUserRoles } from "@/hooks/use-user-roles";

interface ModeratorGateProps {
  children: ReactNode;
}

/** Client-side gate only; the API still enforces moderator permissions. */
export function ModeratorGate({ children }: ModeratorGateProps) {
  const t = useTranslations("datasetModeration");
  const { isModerator, isLoading } = useUserRoles();

  if (isLoading) {
    return <p className="mx-auto max-w-5xl p-4 text-sm text-muted-foreground md:p-6">{t("checkingAccess")}</p>;
  }
  if (!isModerator) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-2 p-4 md:p-6">
        <h1 className="text-2xl font-semibold">{t("notAuthorised")}</h1>
        <p className="text-sm text-muted-foreground">{t("notAuthorisedBody")}</p>
      </div>
    );
  }
  return <>{children}</>;
}
