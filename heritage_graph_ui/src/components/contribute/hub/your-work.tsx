"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  IconAlertCircle,
  IconArrowRight,
  IconChevronRight,
  IconMessage2,
  IconPencilPlus,
  IconTrash,
} from "@tabler/icons-react";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { KindTile } from "@/components/contribute/work/kind-tile";
import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { TONE_CLASS, formatDay, stageMeta } from "@/lib/contribution-stage";
import type { SavedOntologyFormDraft } from "@/lib/ontology/form-drafts";
import { archivalPrimaryButton, archivalSecondaryButton } from "@/lib/shell-styles";
import type { ContributionStage, MyWorkItem } from "@/lib/types/contribution";
import { cn } from "@/lib/utils";

import { draftType, iconFor, type ContributionIntent } from "./type-catalog";
import { SHOWN, type WorkGroup, type YourWork as YourWorkData } from "./use-your-work";

const TRACKER = "/contribute/my-contributions";

const TEXT_LINK =
  "inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-0";
const TITLE_LINK =
  "[overflow-wrap:anywhere] hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

interface GroupProps {
  id: string;
  stage: ContributionStage;
  title: string;
  count?: number;
  more?: { href: string; label: string } | null;
  children: ReactNode;
}

/** One stage of the contributor's work, marked with that stage's icon and tone. */
function Group({ id, stage, title, count, more, children }: GroupProps) {
  const meta = stageMeta(stage);
  return (
    <section aria-labelledby={id} className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span
          aria-hidden
          className={cn("flex size-8 shrink-0 items-center justify-center border", TONE_CLASS[meta.tone])}
        >
          <HgIcon name={meta.icon} className="size-4" />
        </span>
        <h3 id={id} className="font-serif text-xl font-semibold leading-tight text-foreground">
          {title}
        </h3>
        {count !== undefined ? (
          <span className="text-sm tabular-nums text-muted-foreground">{count}</span>
        ) : null}
        {more ? (
          <Link href={more.href} className={cn(TEXT_LINK, "ml-auto")}>
            {more.label}
            <IconChevronRight className="size-4" aria-hidden />
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function SentBackRow({ item }: { item: MyWorkItem }) {
  const locale = useLocale();
  const t = useTranslations("contributeHub.work");
  const title = item.title || t("untitled");
  return (
    <li className="flex gap-4 p-4 sm:p-5">
      <KindTile kind={item.kind} className="hidden sm:flex" />
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <h4 className="text-base font-medium leading-snug text-foreground">
            <Link href={item.links.detail} className={cn(TITLE_LINK, "line-clamp-3")}>
              {title}
            </Link>
          </h4>
          {item.latest_feedback ? (
            <p className="mt-0.5 text-sm text-muted-foreground">
              {t("sentBackOn", { date: formatDay(locale, item.latest_feedback.at) })}
            </p>
          ) : null}
        </div>
        <p className="flex gap-2.5 text-sm leading-relaxed text-foreground">
          <IconMessage2 className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <span className="min-w-0 [overflow-wrap:anywhere]">
            <span className="sr-only">{t("reviewerNote")} </span>
            {item.latest_feedback ? (
              <span className="line-clamp-3">{item.latest_feedback.text}</span>
            ) : (
              t(item.kind === "dataset" ? "checksFailed" : "noNote")
            )}
          </span>
        </p>
        <Button asChild className={cn(archivalPrimaryButton, "h-11 gap-2 px-4 sm:h-9")}>
          {/* Datasets are fixed on their own page, which owns the resubmit step. */}
          <Link
            href={item.links.revise ?? item.links.detail}
            aria-label={t(item.links.revise ? "reviseNamed" : "fixNamed", { title })}
          >
            <IconPencilPlus className="size-4" aria-hidden />
            {t(item.links.revise ? "revise" : "fix")}
          </Link>
        </Button>
      </div>
    </li>
  );
}

interface DraftRowProps {
  icon: ReactNode;
  title: string;
  meta: string;
  href: string;
  onDiscard?: () => void;
}

function DraftRow({ icon, title, meta, href, onDiscard }: DraftRowProps) {
  const t = useTranslations("contributeHub.work");
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
      {icon}
      <div className="min-w-0 flex-1 basis-40">
        <h4 className="line-clamp-2 font-medium leading-snug text-foreground [overflow-wrap:anywhere]">{title}</h4>
        <p className="mt-0.5 text-sm text-muted-foreground">{meta}</p>
      </div>
      <div className="flex items-center gap-2">
        <Button asChild variant="outline" className={cn(archivalSecondaryButton, "h-11 px-4 sm:h-9")}>
          <Link href={href} aria-label={t("resumeNamed", { title })}>
            {t("resume")}
          </Link>
        </Button>
        {onDiscard ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 text-muted-foreground hover:text-destructive sm:size-9"
            aria-label={t("discardNamed", { title })}
            title={t("discard")}
            onClick={onDiscard}
          >
            <IconTrash className="size-4" aria-hidden />
          </Button>
        ) : null}
      </div>
    </li>
  );
}

function CompactList({ items, dateLabel }: { items: MyWorkItem[]; dateLabel: "submittedOn" | "updatedOn" }) {
  const locale = useLocale();
  const t = useTranslations("contributeHub.work");
  return (
    <ul className="divide-y border-y">
      {items.map((item) => (
        <li key={`${item.kind}-${item.id}`} className="py-2.5">
          <Link
            href={item.links.live ?? item.links.detail}
            className={cn(TITLE_LINK, "line-clamp-2 font-medium leading-snug text-foreground")}
          >
            {item.title || t("untitled")}
          </Link>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {t(dateLabel, {
              date: formatDay(locale, dateLabel === "submittedOn" ? item.submitted_at : item.updated_at),
            })}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function YourWorkSkeleton() {
  const t = useTranslations("contributeHub.work");
  return (
    <div role="status" className="space-y-4">
      <span className="sr-only">{t("loading")}</span>
      <div className="divide-y border bg-card" aria-hidden>
        {[0, 1].map((i) => (
          <div key={i} className="flex gap-4 p-5 motion-safe:animate-pulse">
            <span className="size-11 shrink-0 bg-muted" />
            <span className="flex-1 space-y-3">
              <span className="block h-4 w-1/2 bg-muted" />
              <span className="block h-3 w-4/5 bg-muted" />
              <span className="block h-9 w-44 bg-muted" />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface YourWorkProps {
  work: YourWorkData;
  intents: ContributionIntent[];
}

/** What a returning contributor left unfinished, then what is moving, then what is live. */
export function YourWork({ work, intents }: YourWorkProps) {
  const locale = useLocale();
  const t = useTranslations("contributeHub.work");
  const [discarding, setDiscarding] = useState<{ draft: SavedOntologyFormDraft; title: string } | null>(null);

  const { status, summary } = work;
  const groups = summary?.groups;
  const localDrafts = work.localDrafts.flatMap((draft) => {
    const type = draftType(draft.classKey, intents);
    return type ? [{ draft, type }] : [];
  });

  const more = (group: WorkGroup, show: string) =>
    group.total > SHOWN
      ? { href: `${TRACKER}?show=${show}`, label: t("seeAllCount", { count: group.total }) }
      : null;

  return (
    <section aria-labelledby="your-work-h" className="min-w-0 space-y-6">
      <h2 id="your-work-h" className="font-serif text-3xl font-semibold leading-tight text-foreground">
        {t("title")}
      </h2>

      {status === "loading" ? <YourWorkSkeleton /> : null}

      {status === "error" ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-3 border bg-card p-5">
          <IconAlertCircle className="size-5 shrink-0 text-destructive" aria-hidden />
          <p className="min-w-0 flex-1 basis-52 text-sm leading-relaxed text-foreground">{t("loadFailed")}</p>
          <Button
            type="button"
            variant="outline"
            className={cn(archivalSecondaryButton, "h-11 px-4 sm:h-9")}
            onClick={work.retry}
          >
            {t("retry")}
          </Button>
        </div>
      ) : null}

      {groups && groups.sentBack.total > 0 ? (
        <Group
          id="sent-back-h"
          stage="needs_you"
          title={t("sentBack")}
          count={groups.sentBack.total}
          more={more(groups.sentBack, "needs_you")}
        >
          <ul className="divide-y divide-warning/30 border border-warning bg-card">
            {groups.sentBack.items.map((item) => (
              <SentBackRow key={`${item.kind}-${item.id}`} item={item} />
            ))}
          </ul>
        </Group>
      ) : null}

      {status === "ready" && groups && summary.total > 0 && groups.sentBack.total === 0 ? (
        <p className="text-muted-foreground">{t("nothingWaiting")}</p>
      ) : null}

      {localDrafts.length + (groups?.drafts.total ?? 0) > 0 ? (
        <Group id="drafts-h" stage="draft" title={t("drafts")}>
          <ul className="divide-y border bg-card">
            {localDrafts.map(({ draft, type }) => {
              const Icon = iconFor(draft.classKey);
              const title = draft.title || t("unnamedDraft", { type: type.label });
              return (
                <DraftRow
                  key={draft.storageKey}
                  icon={
                    <span
                      aria-hidden
                      className="hidden size-11 shrink-0 items-center justify-center border border-dashed border-input text-muted-foreground sm:flex"
                    >
                      <Icon className="size-5" stroke={1.6} />
                    </span>
                  }
                  title={title}
                  meta={t("draftLocal", { type: type.label, date: formatDay(locale, draft.savedAt) })}
                  href={type.route}
                  onDiscard={() => setDiscarding({ draft, title })}
                />
              );
            })}
            {groups?.drafts.items.map((item) => (
              <DraftRow
                key={`${item.kind}-${item.id}`}
                icon={<KindTile kind={item.kind} className="hidden sm:flex" />}
                title={item.title || t("untitled")}
                meta={t("draftServer", { date: formatDay(locale, item.updated_at) })}
                href={item.links.revise ?? item.links.detail}
              />
            ))}
          </ul>
          {groups && groups.drafts.total > SHOWN ? (
            <Link href={`${TRACKER}?show=draft`} className={TEXT_LINK}>
              {t("allDrafts")}
              <IconArrowRight className="size-4" aria-hidden />
            </Link>
          ) : null}
        </Group>
      ) : null}

      {groups && groups.inReview.total + groups.published.total > 0 ? (
        <div
          className={cn(
            "grid gap-x-8 gap-y-8 pt-2",
            groups.inReview.total > 0 && groups.published.total > 0 && "md:grid-cols-2",
          )}
        >
          {groups.inReview.total > 0 ? (
            <Group id="in-review-h" stage="in_review" title={t("inReview")} more={more(groups.inReview, "in_review")}>
              <CompactList items={groups.inReview.items} dateLabel="submittedOn" />
              {summary.wait ? (
                <p className="text-sm leading-relaxed text-muted-foreground">
                  {t("wait", { days: summary.wait.days, sample: summary.wait.sample })}
                </p>
              ) : null}
            </Group>
          ) : null}
          {groups.published.total > 0 ? (
            <Group id="published-h" stage="published" title={t("published")} more={more(groups.published, "published")}>
              <CompactList items={groups.published.items} dateLabel="updatedOn" />
            </Group>
          ) : null}
        </div>
      ) : null}

      {summary && summary.notAccepted > 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("notAccepted")}{" "}
          <Link href={`${TRACKER}?show=closed`} className={TEXT_LINK}>
            {t("readNotes")}
          </Link>
        </p>
      ) : null}

      <ConfirmActionDialog
        open={discarding !== null}
        onOpenChange={(open) => {
          if (!open) setDiscarding(null);
        }}
        title={t("discardTitle")}
        description={t("discardBody", { title: discarding?.title ?? "" })}
        confirmLabel={t("discardConfirm")}
        cancelLabel={t("discardCancel")}
        confirmVariant="destructive"
        onConfirm={async () => {
          if (discarding) await work.discardDraft(discarding.draft.storageKey);
          setDiscarding(null);
        }}
      />
    </section>
  );
}
