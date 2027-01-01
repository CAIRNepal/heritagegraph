"use client";

import {
  IconAlertTriangle,
  IconArrowRight,
  IconChecklist,
  IconFileText,
  IconFlag,
  IconHistory,
  IconInfoCircle,
  IconSortDescending,
  IconUser,
} from "@tabler/icons-react";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { recordIcon } from "@/lib/record-icon";
import { archivalPrimaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

import { personName, type QueueRow } from "./review-data";
import {
  Claims,
  ContributorFacts,
  DecisionHistory,
  Evidence,
  FlagList,
  RankReasons,
  RecordSignals,
  Section,
  useStandingNote,
} from "./review-parts";
import { useReviewRecord } from "./use-review-record";

const CLAIM_LIMIT = 8;

function PreviewLines() {
  return (
    <div aria-hidden className="space-y-8 p-5">
      {[3, 4, 2].map((lines, i) => (
        <div key={i} className="space-y-3">
          <Skeleton className="h-5 w-40 motion-reduce:animate-none" />
          {Array.from({ length: lines }, (_, n) => (
            <Skeleton key={n} className={cn("h-4 motion-reduce:animate-none", n % 2 ? "w-3/5" : "w-4/5")} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Holds the pane's place while the queue itself is loading. */
export function PreviewSkeleton() {
  return (
    <div aria-hidden className="border border-border bg-card">
      <div className="flex items-start gap-4 border-b border-border p-5">
        <Skeleton className="size-12 shrink-0 motion-reduce:animate-none" />
        <div className="flex-1 space-y-2">
          <Skeleton className="h-6 w-3/5 motion-reduce:animate-none" />
          <Skeleton className="h-4 w-2/5 motion-reduce:animate-none" />
        </div>
      </div>
      <PreviewLines />
    </div>
  );
}

interface ReviewPreviewProps {
  id: string;
  /** The queue row, when it is on this page: its heading shows before the record loads. */
  row?: QueueRow;
  token?: string;
  href: string;
}

/** The selected record beside the queue. It is for reading; decisions stay on the record page. */
export function ReviewPreview({ id, row, token, href }: ReviewPreviewProps) {
  const t = useTranslations("reviewWorkspace");
  const { record, error, retry } = useReviewRecord(id, token, t("record.loadFailed"), 150);
  const head = record ?? row;
  const note = useStandingNote(head);
  const author = personName(head?.contributor);

  return (
    <section
      aria-label={t("preview.label")}
      aria-busy={!record && !error}
      className="sticky top-20 flex max-h-[calc(100dvh-6rem)] min-w-0 flex-col border border-border bg-card"
    >
      <header className="space-y-3 border-b border-border p-5">
        <div className="flex items-start gap-4">
          <span
            aria-hidden
            className="flex size-12 shrink-0 items-center justify-center border border-border bg-secondary text-secondary-foreground"
          >
            <HgIcon name={recordIcon(head?.record_type, head?.category)} className="size-6" />
          </span>
          <div className="min-w-0 flex-1">
            {head ? (
              <>
                <h2 className="line-clamp-3 font-serif text-2xl leading-tight font-semibold break-words">
                  {head.name || t("untitled")}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  <span className="capitalize">{head.record_type || head.category || t("unknownType")}</span>
                  {author ? ` ${t("by", { author })}` : null}
                </p>
              </>
            ) : error ? null : (
              <div className="space-y-2">
                <Skeleton className="h-6 w-3/5 motion-reduce:animate-none" />
                <Skeleton className="h-4 w-2/5 motion-reduce:animate-none" />
              </div>
            )}
          </div>
          <Button asChild className={cn(archivalPrimaryButton, "h-11 shrink-0 gap-2 px-4")}>
            <Link href={href}>
              {t("preview.open")}
              <IconArrowRight aria-hidden className="size-4" />
            </Link>
          </Button>
        </div>
        {head ? (
          <RecordSignals
            {...head}
            flagCount={record ? record.flags.length : (row?.flag_count ?? 0)}
            hasConflicts={
              record ? record.flags.some((f) => f.flag_type === "contradiction") : Boolean(row?.has_conflicts)
            }
          />
        ) : null}
        {note ? (
          <p className="flex gap-2 text-sm">
            <IconInfoCircle aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            {note}
          </p>
        ) : null}
      </header>

      {error ? (
        <div role="alert" className="flex flex-col items-start gap-3 p-5">
          <p className="flex gap-2 text-sm">
            <IconAlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
            {error}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={retry}>
            {t("tryAgain")}
          </Button>
        </div>
      ) : record ? (
        <div
          key={record.entity_id}
          role="region"
          tabIndex={0}
          aria-label={t("preview.details", { name: record.name || t("untitled") })}
          className="min-h-0 divide-y divide-border overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          {record.flags.length ? (
            <Section title={t("record.flagsTitle")} icon={IconFlag}>
              <FlagList record={record} />
            </Section>
          ) : null}
          <Section title={t("record.evidenceTitle")} icon={IconFileText}>
            <Evidence record={record} />
          </Section>
          <Section title={t("record.claimsTitle")} icon={IconChecklist}>
            <Claims record={record} limit={CLAIM_LIMIT} />
          </Section>
          <Section title={t("rank.title")} icon={IconSortDescending}>
            <RankReasons record={record} />
          </Section>
          <Section title={t("record.contributorTitle")} icon={IconUser}>
            <ContributorFacts record={record} />
          </Section>
          <Section title={t("record.decisionsTitle")} icon={IconHistory}>
            <DecisionHistory record={record} />
          </Section>
        </div>
      ) : (
        <div role="status">
          <span className="sr-only">{t("preview.loading")}</span>
          <PreviewLines />
        </div>
      )}
    </section>
  );
}
