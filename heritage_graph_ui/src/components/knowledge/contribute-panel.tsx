"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { ForkButton } from "@/components/fork-button";
import { HgIcon } from "@/components/hg-icon";
import { StageBadge } from "@/components/contribute/work/stage-badge";
import { Button } from "@/components/ui/button";
import { asStage } from "@/lib/contribution-stage";
import type { MyWorkDetail } from "@/lib/types/contribution";

interface ContributePanelProps {
  entityId: string;
  entityName: string;
  /** Published records only: an unpublished one is changed by its author. */
  published: boolean;
  /** The typed record's edit form; null when a fork is the only way to change it. */
  editHref: string | null;
  photosHref: string | null;
  /** This contribution in the reader's own work, when it is theirs. */
  mine: MyWorkDetail | null;
  signedIn: boolean;
  onDiscuss: () => void;
}

function Row({ hint, children }: { hint: string; children: ReactNode }) {
  return (
    <li className="space-y-1.5 py-3.5 first:pt-0 last:pb-0">
      {children}
      <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
    </li>
  );
}

/** What a contributor can do with this record, and what happens after. */
export function ContributePanel({
  entityId,
  entityName,
  published,
  editHref,
  photosHref,
  mine,
  signedIn,
  onDiscuss,
}: ContributePanelProps) {
  const t = useTranslations("recordActions.panel");
  const tStage = useTranslations("myContributions.stages");
  const stage = mine ? asStage(mine.stage) : null;

  return (
    <div className="space-y-4">
      {mine && stage ? (
        <section aria-labelledby="mine-heading" className="space-y-3 border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="mine-heading" className="text-sm font-semibold">{t("mineHeading")}</h2>
            <StageBadge stage={stage} />
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">{tStage(`${stage}.hint`)}</p>
          {mine.links.revise ? (
            <Button asChild size="sm" className="w-full">
              <Link href={mine.links.revise}>{t("revise")}</Link>
            </Button>
          ) : null}
          <Button asChild size="sm" variant="outline" className="w-full">
            <Link href={mine.links.detail}>{t("track")}</Link>
          </Button>
        </section>
      ) : null}

      <section aria-labelledby="improve-heading" className="border border-border bg-card p-4">
        <h2 id="improve-heading" className="mb-4 text-sm font-semibold">{t("heading")}</h2>
        <ul className="divide-y divide-border">
          {published && editHref ? (
            <Row hint={t("editHint")}>
              <Button asChild size="sm" className="w-full justify-start gap-2">
                <Link href={editHref}>
                  <HgIcon name="contribute" className="size-4" />
                  {t("edit")}
                </Link>
              </Button>
            </Row>
          ) : null}
          {published ? (
            <Row hint={t("forkHint")}>
              <ForkButton
                entityId={entityId}
                entityName={entityName}
                variant={editHref ? "outline" : "default"}
                className="w-full justify-start gap-2"
              />
            </Row>
          ) : null}
          {published && photosHref ? (
            <Row hint={t("photosHint")}>
              <Button asChild size="sm" variant="outline" className="w-full justify-start gap-2">
                <Link href={photosHref}>
                  <HgIcon name="upload" className="size-4" />
                  {t("photos")}
                </Link>
              </Button>
            </Row>
          ) : null}
          <Row hint={t("discussHint")}>
            <Button size="sm" variant="outline" className="w-full justify-start gap-2" onClick={onDiscuss}>
              <HgIcon name="community" className="size-4" />
              {t("discuss")}
            </Button>
          </Row>
        </ul>
        <p className="mt-4 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
          {t("process")} {signedIn ? null : t("signIn")}
        </p>
      </section>
    </div>
  );
}
