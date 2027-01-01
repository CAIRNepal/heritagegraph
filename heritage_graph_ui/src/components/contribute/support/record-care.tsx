"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

import { Button } from "@/components/ui/button";

import { useLoad } from "./api";
import { Loaded, PageShell } from "./common";
import { OralAccountsEditor } from "./oral-account";
import { NewRecordPhotos } from "./record-photos";
import { takeLeftovers } from "./submission-extras";
import { VisibilityPanel } from "./visibility";

function Inner({ entityId }: { entityId: string }) {
  const t = useTranslations("contributorSupport.care");
  const failed = useSearchParams().get("failed");
  const record = useLoad<{ record_name: string }>(`records/${entityId}/visibility/`);
  const [leftovers] = useState(() => takeLeftovers(entityId));

  return (
    <PageShell icon="heritage-site" title={record.data?.record_name ?? t("title")} intro={t("intro")}>
      <Loaded state={record} onRetry={record.reload}>
        {() => (
          <div className="space-y-6">
            {failed ? (
              <p role="alert" className="border border-destructive p-3 text-sm text-destructive">
                {t("partFailed")}
              </p>
            ) : null}
            <VisibilityPanel entityId={entityId} />
            <OralAccountsEditor entityId={entityId} />
            <NewRecordPhotos entityId={entityId} initial={leftovers} />
            <div className="flex flex-wrap gap-3">
              <Button asChild variant="outline" className="min-h-11">
                <Link href={`/contribute/inscriptions?record=${entityId}`}>{t("inscriptions")}</Link>
              </Button>
              <Button asChild variant="outline" className="min-h-11">
                <Link href={`/contribute/my-contributions/entity/${entityId}`}>{t("status")}</Link>
              </Button>
            </div>
          </div>
        )}
      </Loaded>
    </PageShell>
  );
}

export function RecordCare({ entityId }: { entityId: string }) {
  return (
    <Suspense>
      <Inner entityId={entityId} />
    </Suspense>
  );
}
