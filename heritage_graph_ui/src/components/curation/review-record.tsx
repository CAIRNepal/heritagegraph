"use client";

import {
  IconActivity,
  IconAlertTriangle,
  IconArrowLeft,
  IconArrowsSplit,
  IconChecklist,
  IconChecks,
  IconChevronLeft,
  IconChevronRight,
  IconFileText,
  IconFlag,
  IconHistory,
  IconSortDescending,
  IconUser,
  IconUsers,
  IconVersions,
} from "@tabler/icons-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";

import { AccessDenied } from "@/components/access-denied";
import { HgIcon } from "@/components/hg-icon";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useUserRoles } from "@/hooks/use-user-roles";
import { TONE_CLASS, formatDay } from "@/lib/contribution-stage";
import { recordIcon } from "@/lib/record-icon";
import { archivalPrimaryButton, archivalSecondaryButton } from "@/lib/shell-styles";
import { cn } from "@/lib/utils";

import { SpeakerContextPanel } from "@/components/contribute/support/oral-account";

import { ReviewAids } from "./aids/review-aids";
import { ProposedPhotos } from "./proposed-photos";
import {
  personName,
  previousRevision,
  revisionUnderReview,
  type QueuePosition,
  type ReviewRecord as ReviewRecordData,
} from "./review-data";
import { DecisionPanel, outcomeOf } from "./review-decision-panel";
import { ForkActions, ForkDetails } from "./review-fork";
import {
  Claims,
  ContributorFacts,
  DecisionHistory,
  Evidence,
  Fact,
  FlagList,
  RankReasons,
  RecordSignals,
  Section,
  Wait,
  useCodeLabel,
} from "./review-parts";
import { DecisionReasonsPanel } from "./support/reason-codes";
import { ReviewChecklist, ReviewNotices, ReviewPeople } from "./support/review-support-panels";
import { queueHref, readQueueView, recordHref } from "./review-queue-params";
import { useQueuePosition, useReviewRecord } from "./use-review-record";

const ACTIVITY_LIMIT = 10;
const TABS = [
  { value: "evidence", icon: IconFileText },
  { value: "people", icon: IconUsers },
  { value: "history", icon: IconHistory },
] as const;

export function ReviewRecord() {
  const t = useTranslations("reviewWorkspace");
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const { data: session, status } = useSession();
  const roles = useUserRoles();
  // If the role lookup itself failed, ask the API: it is the authority.
  const allowed = roles.isReviewer || Boolean(roles.error);
  const token = allowed ? session?.accessToken : undefined;

  const view = useMemo(() => readQueueView(params), [params]);
  const { record, error, reload, retry } = useReviewRecord(id, token, t("record.loadFailed"));
  const position = useQueuePosition(id, view, token);

  if (status === "authenticated" && !roles.isLoading && !allowed) {
    return <AccessDenied requiredRole="reviewer" userEmail={session?.user?.email} />;
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 pb-16 xl:max-w-[100rem]">
      <RecordNav
        position={position}
        backHref={queueHref(view, id, position?.position)}
        label={t(`queues.${view.queue}`)}
        hrefFor={(other) => recordHref(other, view)}
      />
      {record ? (
        <RecordBody
          // A new record starts with an empty decision, never the last one's.
          key={record.entity_id}
          record={record}
          token={token}
          next={
            position?.next_open
              ? { href: recordHref(position.next_open.entity_id, view), name: position.next_open.name || t("untitled") }
              : null
          }
          afterHref={queueHref(view, position?.next?.entity_id, position?.position)}
          reload={reload}
        />
      ) : error ? (
        <div role="alert" className="flex flex-col items-center gap-4 border border-border bg-card px-6 py-14 text-center">
          <IconAlertTriangle aria-hidden className="size-10 text-destructive" />
          <h1 className="font-serif text-2xl font-semibold">{t("record.loadFailed")}</h1>
          <p className="max-w-md">{error}</p>
          <Button type="button" variant="outline" className={cn(archivalSecondaryButton, "h-11 px-5")} onClick={retry}>
            {t("tryAgain")}
          </Button>
        </div>
      ) : (
        <RecordSkeleton />
      )}
    </div>
  );
}

interface RecordNavProps {
  position: QueuePosition | null;
  backHref: string;
  label: string;
  hrefFor: (id: string) => string;
}

function RecordNav({ position, backHref, label, hrefFor }: RecordNavProps) {
  const t = useTranslations("reviewWorkspace.record");
  return (
    <nav aria-label={t("nav")} className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
      <Link
        href={backHref}
        className="-ml-2 inline-flex min-h-11 items-center gap-2 px-2 text-sm font-medium hover:text-primary focus-visible:outline-2 focus-visible:outline-ring"
      >
        <IconArrowLeft aria-hidden className="size-4" />
        {t("backToQueue")}
      </Link>
      {position?.position ? (
        <div className="flex items-center gap-3">
          <p className="text-sm text-muted-foreground tabular-nums">
            {t("position", { position: position.position, count: position.count, queue: label })}
          </p>
          <div className="flex divide-x divide-border border border-border bg-card">
            <StepLink to={position.previous} hrefFor={hrefFor} label={t("previousRecord")} icon={IconChevronLeft} />
            <StepLink to={position.next} hrefFor={hrefFor} label={t("nextRecord")} icon={IconChevronRight} />
          </div>
        </div>
      ) : null}
    </nav>
  );
}

interface StepLinkProps {
  to: { entity_id: string; name: string } | null;
  hrefFor: (id: string) => string;
  label: string;
  icon: typeof IconChevronLeft;
}

function StepLink({ to, hrefFor, label, icon: StepIcon }: StepLinkProps) {
  const cell = "flex size-11 items-center justify-center";
  return to ? (
    <Link
      href={hrefFor(to.entity_id)}
      aria-label={`${label}: ${to.name}`}
      title={to.name}
      className={cn(cell, "hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring")}
    >
      <StepIcon aria-hidden className="size-5" />
    </Link>
  ) : (
    <span className={cn(cell, "text-muted-foreground/50")}>
      <StepIcon aria-hidden className="size-5" />
    </span>
  );
}

interface RecordBodyProps {
  record: ReviewRecordData;
  token?: string;
  next: { href: string; name: string } | null;
  afterHref: string;
  reload: () => void;
}

function RecordBody({ record, token, next, afterHref, reload }: RecordBodyProps) {
  const locale = useLocale();
  const t = useTranslations("reviewWorkspace");
  const label = useCodeLabel();
  const revision = revisionUnderReview(record);
  const before = previousRevision(record);
  const days = record.triage_breakdown?.days_in_review;
  const reviewable = ["new", "resubmitted", "revised"].includes(record.review_state ?? "");
  const dual = record.dual_review;

  // "Next record" unmounts the link that held focus: pick up at the new title.
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body) titleRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <>
      <header className="flex items-start gap-4 border border-border bg-hero-to p-5 text-hero-foreground md:p-6">
        <span
          aria-hidden
          className="hidden size-14 shrink-0 items-center justify-center border border-hero-foreground/30 sm:flex"
        >
          <HgIcon name={recordIcon(record.record_type, record.category)} className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h1
            ref={titleRef}
            tabIndex={-1}
            className="font-serif text-3xl leading-tight font-semibold text-balance break-words outline-none"
          >
            {record.name || t("untitled")}
          </h1>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm">
            <span className="capitalize">{record.record_type || record.category || t("unknownType")}</span>
            <span>{t("by", { author: personName(record.contributor) })}</span>
            {record.review_state !== "waiting_on_contributor" ? (
              <span>{t("submittedOn", { date: formatDay(locale, record.state_since ?? record.created_at) })}</span>
            ) : null}
            <span className="first-letter:uppercase">{label("statuses", record.status)}</span>
          </p>
        </div>
      </header>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_25rem] xl:grid-rows-[auto_1fr]">
        <div className="min-w-0 divide-y divide-border border border-border bg-card">
          <div className="space-y-4 p-5 empty:hidden">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {reviewable && typeof days === "number" ? <Wait days={days} /> : null}
              <RecordSignals
                {...record}
                flagCount={record.flags.length}
                hasConflicts={record.flags.some((f) => f.flag_type === "contradiction")}
                isFork={record.is_fork}
              />
            </div>
            {dual?.required ? (
              <div className={cn("flex gap-3 border p-3 text-sm", TONE_CLASS.action)}>
                <IconChecks aria-hidden className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-medium">{t("record.dualTitle")}</p>
                  <p>
                    {t("record.dualBody", {
                      reasons: dual.reasons.join(", "),
                      count: dual.approvals_count ?? dual.approvals.length,
                      needed: dual.needed,
                    })}
                    {dual.approvals.length ? ` ${t("record.dualBy", { names: dual.approvals.join(", ") })}` : null}
                  </p>
                </div>
              </div>
            ) : null}
            {record.flags.length ? <FlagList record={record} /> : null}
          </div>
          <Section title={t("record.evidenceTitle")} icon={IconFileText}>
            <Evidence record={record} />
          </Section>
          <Section
            title={before ? t("record.claimsAndChanges") : t("record.claimsTitle")}
            icon={IconChecklist}
            aside={
              revision
                ? t("record.revisionBy", {
                    number: revision.revision_number,
                    name: personName(revision.created_by),
                    date: formatDay(locale, revision.created_at),
                  })
                : null
            }
          >
            <div className="space-y-6">
              <Claims record={record} />
              <ProposedPhotos revisionData={revision?.data ?? {}} />
            </div>
          </Section>
        </div>

        <div className="space-y-5 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:h-full">
          {record.is_fork && record.fork_context?.fork_status === "active" ? (
            <ForkActions fork={record.fork_context} token={token} onDone={reload} />
          ) : null}
          <DecisionPanel record={record} token={token} next={next} backHref={afterHref} onDecided={reload} />
        </div>

        <div className="min-w-0 space-y-5">
          <ReviewNotices entityId={record.entity_id} />
          <Tabs defaultValue="evidence" className="gap-4">
            <TabsList className="h-auto w-full justify-start gap-0 overflow-x-auto border-b border-border bg-transparent p-0">
              {TABS.map(({ value, icon: TabIcon }) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="h-11 flex-none gap-2 border-0 border-b-2 border-transparent px-3 text-sm text-muted-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none sm:px-4 dark:data-[state=active]:bg-transparent"
                >
                  <TabIcon aria-hidden className="size-4 max-sm:hidden" />
                  {t(`record.tabs.${value}`)}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="evidence" className="space-y-4">
              <ReviewChecklist entityId={record.entity_id} />
              <SpeakerContextPanel entityId={record.entity_id} />
              <ReviewAids entityId={record.entity_id} />
            </TabsContent>
            <TabsContent value="people">
              <ReviewPeople entityId={record.entity_id} />
            </TabsContent>
            <TabsContent value="history" className="space-y-4">
        {record.review_decisions.length ? <DecisionReasonsPanel entityId={record.entity_id} /> : null}
        <div className="divide-y divide-border border border-border bg-card">
          <Section title={t("record.decisionsTitle")} icon={IconHistory}>
            <DecisionHistory record={record} />
          </Section>
          <Section title={t("record.contributorTitle")} icon={IconUser}>
            <ContributorFacts record={record} />
          </Section>
          {record.is_fork && record.fork_context ? (
            <Section title={t("forkDetails.title")} icon={IconArrowsSplit}>
              <ForkDetails fork={record.fork_context} entityId={record.entity_id} />
            </Section>
          ) : null}
          {reviewable ? (
            <Section title={t("rank.title")} icon={IconSortDescending}>
              <RankReasons record={record} />
            </Section>
          ) : null}
          {record.revisions.length > 1 ? (
            <Section title={t("record.revisionsTitle")} icon={IconVersions}>
              <ol className="space-y-1.5 text-sm">
                {record.revisions.map((r) => (
                  <li key={r.revision_id} className="flex flex-wrap gap-x-3">
                    <span className="font-medium tabular-nums">
                      {t("record.revisionNumber", { number: r.revision_number })}
                    </span>
                    <span className="text-muted-foreground">
                      {t("record.byOn", { name: personName(r.created_by), date: formatDay(locale, r.created_at) })}
                    </span>
                    {r.revision_id === revision?.revision_id ? <span>{t("record.underReview")}</span> : null}
                  </li>
                ))}
              </ol>
            </Section>
          ) : null}
          <Section title={t("record.activityTitle")} icon={IconActivity}>
            {record.activities.length ? (
              <ol className="space-y-2.5 text-sm">
                {record.activities.slice(0, ACTIVITY_LIMIT).map((a) => (
                  <li key={a.activity_id}>
                    <p>
                      <span className="font-medium">{label("activities", a.activity_type)}</span>{" "}
                      <span className="text-muted-foreground">
                        {t("record.byOn", { name: personName(a.user), date: formatDay(locale, a.created_at) })}
                      </span>
                    </p>
                    {a.comment ? <p className="line-clamp-2 max-w-[65ch] break-words">{a.comment}</p> : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-sm text-muted-foreground">{t("record.noActivity")}</p>
            )}
          </Section>
          <Section title={t("record.detailsTitle")} icon={IconFlag} className="[&_h3_svg]:hidden">
            <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
              <Fact label={t("record.created")}>{formatDay(locale, record.created_at)}</Fact>
              <Fact label={t("record.updated")}>{formatDay(locale, record.updated_at)}</Fact>
              <Fact label={t("record.access")}>
                {label("tiers", String(revision?.data?.access_tier || "public"))}
              </Fact>
            </dl>
          </Section>
        </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
      <DecisionBar show={!outcomeOf(record)} />
    </>
  );
}

/** Keeps the decision one tap away where it sits below the claims. */
function DecisionBar({ show }: { show: boolean }) {
  const t = useTranslations("reviewWorkspace.decision");
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const panel = document.getElementById("decision");
    if (!panel || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting));
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  if (!show || inView) return null;
  return (
    // The right padding keeps clear of the chat button.
    <div className="sticky bottom-0 z-20 -mx-4 border-t border-border bg-background py-3 pr-22 pl-4 md:-mx-6 md:pl-6 xl:hidden">
      <Button
        type="button"
        className={cn(archivalPrimaryButton, "h-11 w-full")}
        onClick={() => {
          const panel = document.getElementById("decision");
          panel?.scrollIntoView({ block: "start" });
          panel?.querySelector<HTMLElement>("input:not(:disabled)")?.focus({ preventScroll: true });
        }}
      >
        {t("goTo")}
      </Button>
    </div>
  );
}

export function RecordSkeleton() {
  const t = useTranslations("reviewWorkspace.record");
  const bar = "motion-reduce:animate-none";
  return (
    <div role="status">
      <span className="sr-only">{t("loading")}</span>
      <div aria-hidden className="space-y-5">
        <div className="space-y-3 border border-border bg-card p-6">
          <Skeleton className={cn("h-8 w-2/5", bar)} />
          <Skeleton className={cn("h-4 w-3/5", bar)} />
        </div>
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_25rem]">
          {[6, 5].map((lines) => (
            <div key={lines} className="space-y-5 border border-border bg-card p-5">
              <Skeleton className={cn("h-6 w-40", bar)} />
              {Array.from({ length: lines }, (_, n) => (
                <Skeleton key={n} className={cn("h-5", bar, n % 2 ? "w-3/5" : "w-4/5")} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
