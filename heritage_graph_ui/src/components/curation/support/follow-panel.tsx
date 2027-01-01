"use client";

import { IconBell, IconBellOff, IconBellRinging } from "@tabler/icons-react";
import { useTranslations } from "next-intl";

import { dataApiPath } from "@/lib/api-paths";
import { Button } from "@/components/ui/button";

import { useSupportAction, useSupportSummary } from "./support-api";
import { ActionError, EmptyNote, Loaded, SupportSection } from "./support-shell";

/** Feature 19: hear about contradictions and flags on an accepted record. */
export function FollowPanel({ entityId }: { entityId: string }) {
  const t = useTranslations("reviewSupport");
  const { load, retry } = useSupportSummary(entityId);
  const { run, busy, error } = useSupportAction();
  const url = `${dataApiPath("review-support", entityId, "follow")}/`;

  return (
    <Loaded load={load} retry={retry}>
      {(data) => (
        <SupportSection icon={IconBell} title={t("follow.title")} description={t("follow.description")}>
          {data.following ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="flex items-center gap-2 text-sm text-foreground">
                <IconBellRinging aria-hidden className="size-4 text-success" />
                {t("follow.following")}
              </p>
              <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => run("DELETE", url)}>
                <IconBellOff aria-hidden className="size-4" />
                {t("follow.stop")}
              </Button>
            </div>
          ) : data.accepted ? (
            <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => run("POST", url)}>
              <IconBell aria-hidden className="size-4" />
              {t("follow.start")}
            </Button>
          ) : (
            <EmptyNote icon={IconBell}>{t("follow.notAccepted")}</EmptyNote>
          )}
          <ActionError message={error} />
        </SupportSection>
      )}
    </Loaded>
  );
}
