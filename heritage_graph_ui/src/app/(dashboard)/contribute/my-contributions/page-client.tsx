"use client";

import { IconArrowRight, IconChevronRight, IconMessage2, IconPencilPlus } from "@tabler/icons-react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useId, useState } from "react";

import { HgIcon, type HgIconName } from "@/components/hg-icon";
import { KindTile } from "@/components/contribute/work/kind-tile";
import { ProgressTimeline } from "@/components/contribute/work/progress-timeline";
import { StageBadge } from "@/components/contribute/work/stage-badge";
import { ListSearch } from "@/components/list-controls";
import { ListPager } from "@/components/list-pager";
import { ListEmpty, ListError, ListNoMatches, ListSkeleton } from "@/components/list-states";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useListState } from "@/hooks/use-list-state";
import { usePagedList } from "@/hooks/use-paged-list";
import { getApiErrorMessage } from "@/lib/api-client";
import { asStage, formatDay, needsAttention } from "@/lib/contribution-stage";
import { fetchMyWork } from "@/lib/my-work-api";
import { archivalPrimaryButton, archivalSecondaryButton } from "@/lib/shell-styles";
import type { ContributionStage, MyWorkItem, MyWorkPage, TypicalWait } from "@/lib/types/contribution";
import { cn } from "@/lib/utils";

/** The API returns at most 50 rows a page. */
const PAGE_SIZES = [10, 20, 50] as const;

type Filter = "all" | "needs_you" | "draft" | "in_review" | "published" | "closed";
const FILTERS: Filter[] = ["all", "needs_you", "draft", "in_review", "published", "closed"];

const FILTER_STAGES: Record<Exclude<Filter, "all">, ContributionStage[]> = {
  needs_you: ["needs_you"],
  draft: ["draft"],
  in_review: ["in_review", "processing"],
  published: ["published"],
  closed: ["not_accepted", "withdrawn", "superseded", "unknown"],
};

// ── one contribution ───────────────────────────────────────────────────────

function WorkRow({ item }: { item: MyWorkItem }) {
  const t = useTranslations("myContributions");
  const locale = useLocale();
  const stage = asStage(item.stage);
  const attention = needsAttention(stage);

  return (
    <li className="group relative grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 p-5 transition-colors hover:bg-muted/50 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
      <KindTile kind={item.kind} />

      <div className="min-w-0 space-y-1.5">
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span className="label-caps">{t(`kinds.${item.kind}`)}</span>
          <span aria-hidden>/</span>
          <span className="font-mono">{item.ref}</span>
        </p>
        <h3 className="text-base font-medium leading-snug text-foreground">
          {/* The whole row is the link; the revise button sits above it. */}
          <Link
            href={item.links.detail}
            className="after:absolute after:inset-0 group-hover:text-primary focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-[-2px] focus-visible:after:outline-ring"
          >
            {item.title || t("untitled")}
          </Link>
        </h3>
        <p className="text-sm text-muted-foreground">{t(`stages.${stage}.hint`)}</p>
        <ProgressTimeline stage={stage} variant="compact" className="max-w-56 pt-1" />
      </div>

      <div className="col-span-2 flex items-center justify-between gap-3 sm:col-span-1 sm:flex-col sm:items-end sm:justify-start">
        <StageBadge stage={stage} />
        <span className="text-xs text-muted-foreground">
          {t("submittedOn", { date: formatDay(locale, item.submitted_at) })}
        </span>
        <IconChevronRight
          aria-hidden
          className="hidden size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary sm:mt-auto sm:block"
        />
      </div>

      {item.latest_feedback ? (
        <div
          className={cn(
            "col-span-2 flex gap-3 border p-3 sm:col-span-3 sm:ml-15",
            attention ? "border-warning bg-warning-soft" : "border-border bg-background",
          )}
        >
          <IconMessage2
            aria-hidden
            className={cn("mt-0.5 size-4 shrink-0", attention ? "text-warning-on-soft" : "text-muted-foreground")}
          />
          <div className="min-w-0 space-y-0.5">
            <p className="label-caps text-muted-foreground">{t("reviewer")}</p>
            <p className="line-clamp-2 text-sm text-foreground">{item.latest_feedback.text}</p>
          </div>
        </div>
      ) : null}

      {item.links.revise ? (
        <div className="relative z-10 col-span-2 sm:col-span-3 sm:ml-15">
          <Button asChild size="sm" className={cn(archivalPrimaryButton, "h-9 gap-2 px-4")}>
            <Link href={item.links.revise}>
              <IconPencilPlus aria-hidden className="size-4" />
              {t("detail.revise")}
            </Link>
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function WorkList({ items, tone = "default" }: { items: MyWorkItem[]; tone?: "default" | "action" }) {
  return (
    <ul
      className={cn(
        "divide-y border bg-card",
        tone === "action" ? "divide-warning/40 border-warning" : "divide-border border-border",
      )}
    >
      {items.map((item) => (
        <WorkRow key={`${item.kind}-${item.id}`} item={item} />
      ))}
    </ul>
  );
}

// ── the journey band ───────────────────────────────────────────────────────

const JOURNEY: { key: "received" | "review" | "published"; icon: HgIconName }[] = [
  { key: "received", icon: "upload" },
  { key: "review", icon: "search" },
  { key: "published", icon: "heritage-site" },
];

function JourneyBand({
  counts,
  wait,
}: {
  counts: Record<"received" | "review" | "published", number> | null;
  wait: TypicalWait | null;
}) {
  const t = useTranslations("myContributions");
  return (
    <section
      aria-labelledby="journey-heading"
      className="bg-hero-to p-6 text-hero-foreground md:p-8"
    >
      <h2 id="journey-heading" className="font-serif text-2xl font-semibold">
        {t("journey.label")}
      </h2>
      <ol className="mt-6 grid gap-6 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-start md:gap-4">
        {JOURNEY.map((step, i) => (
          <li key={step.key} className="contents">
            {i > 0 ? (
              <IconArrowRight aria-hidden className="mt-3 hidden size-5 text-hero-foreground/60 md:block" />
            ) : null}
            <div className="flex gap-4">
              <span className="flex size-12 shrink-0 items-center justify-center border border-hero-foreground/35">
                <HgIcon name={step.icon} className="size-6" />
              </span>
              <div className="space-y-1">
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-serif text-xl font-semibold">{t(`journey.${step.key}`)}</span>
                  {counts ? (
                    <span className="text-sm text-hero-foreground/80">
                      {t("journey.count", { count: counts[step.key] })}
                    </span>
                  ) : null}
                </p>
                <p className="text-sm leading-relaxed text-hero-foreground/85">
                  {t(`journey.${step.key}Body`)}
                </p>
              </div>
            </div>
          </li>
        ))}
      </ol>
      {wait ? (
        <p className="mt-6 border-t border-hero-foreground/25 pt-4 text-sm text-hero-foreground/85">
          {t("wait", { days: wait.days, sample: wait.sample })}
        </p>
      ) : null}
    </section>
  );
}

// ── page ───────────────────────────────────────────────────────────────────

export default function MyContributionsClient() {
  const t = useTranslations("myContributions");
  const { data: session, status: sessionStatus } = useSession();
  const token = (session as { accessToken?: string } | null)?.accessToken;

  const listId = useId();
  const { page, pageSize, pageSizes, filters, setPage, setPageSize, setFilters } = useListState({
    pageSizes: PAGE_SIZES,
    filters: { q: "", show: "all" },
  });
  const { q } = filters;
  const filter: Filter = FILTERS.find((f) => f === filters.show) ?? "all";

  const [stageCounts, setStageCounts] = useState<MyWorkPage["stage_counts"] | null>(null);
  const [wait, setWait] = useState<TypicalWait | null>(null);
  // The journey band describes everything sent, so a search must not change it.
  const [journeyStages, setJourneyStages] = useState<MyWorkPage["stage_counts"] | null>(null);

  const load = useCallback(async () => {
    const work = await fetchMyWork(token ?? "", {
      page,
      pageSize,
      stages: filter === "all" ? undefined : FILTER_STAGES[filter],
      search: q,
    });
    setStageCounts(work.stage_counts);
    if (!q) setJourneyStages(work.stage_counts);
    setWait(work.typical_wait ?? null);
    return work;
  }, [token, page, pageSize, filter, q]);
  const {
    rows: items,
    total,
    loading,
    error,
    reload,
  } = usePagedList<MyWorkItem>(sessionStatus === "authenticated" && token ? load : null);

  const sum = (counts: MyWorkPage["stage_counts"], stages: readonly ContributionStage[]) =>
    stages.reduce((n, stage) => n + (counts[stage] ?? 0), 0);
  const everyStage = (counts: MyWorkPage["stage_counts"]) => Object.values(counts).reduce((n, c) => n + c, 0);

  const journeyCounts = journeyStages
    ? {
        received: everyStage(journeyStages) - (journeyStages.draft ?? 0),
        // The same stages as the "In review" filter: work sent back is with the contributor.
        review: sum(journeyStages, FILTER_STAGES.in_review),
        published: journeyStages.published ?? 0,
      }
    : null;
  const filterCount = (f: Filter) =>
    !stageCounts ? null : f === "all" ? everyStage(stageCounts) : sum(stageCounts, FILTER_STAGES[f]);
  const anything = q !== "" || (filterCount("all") ?? 0) > 0;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-10 pb-16">
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 pt-2">
        <div className="max-w-2xl">
          <h1 className="text-balance font-serif text-4xl font-semibold leading-tight tracking-tight md:text-5xl">
            {t("title")}
          </h1>
          <p className="mt-3 text-pretty text-base leading-relaxed text-muted-foreground md:text-lg">
            {t("lead")}
          </p>
        </div>
        <Button asChild variant="outline" className={cn(archivalSecondaryButton, "h-11 gap-2 px-5")}>
          <Link href="/contribute">
            <IconPencilPlus aria-hidden className="size-4" />
            {t("newContribution")}
          </Link>
        </Button>
      </header>

      <JourneyBand counts={journeyCounts} wait={wait} />

      {sessionStatus === "unauthenticated" ? (
        <section className="border border-border bg-card p-8 text-center">
          <p className="text-muted-foreground">{t("signInPrompt")}</p>
        </section>
      ) : items === null && !error ? (
        <ListSkeleton rows={6} />
      ) : (
        <>
          {error ? (
            <ListError message={getApiErrorMessage(error, t("loadFailed"))} onRetry={() => void reload()} />
          ) : null}

          {!anything && !error ? (
            <ListEmpty
              icon="contribute"
              title={t("emptyTitle")}
              description={t("emptyBody")}
              action={
                <Button asChild className={cn(archivalPrimaryButton, "h-11 px-5")}>
                  <Link href="/contribute">{t("startContributing")}</Link>
                </Button>
              }
            />
          ) : null}

          {anything ? (
            <section aria-labelledby="all-heading" className="flex flex-col gap-4">
              <h2 id="all-heading" className="font-serif text-2xl font-semibold">
                {filter === "all" ? t("everythingElse") : filter === "needs_you" ? t("waitingForYou") : t(`filters.${filter}`)}
              </h2>
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div role="group" aria-label={t("filters.label")} className="flex flex-wrap gap-2">
                  {FILTERS.map((f) => {
                    const active = filter === f;
                    const count = filterCount(f);
                    return (
                      <button
                        key={f}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setFilters({ show: f })}
                        className={cn(
                          "inline-flex h-9 items-center gap-2 border px-3.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                          active
                            ? "border-primary-fill bg-primary-fill text-primary-fill-foreground"
                            : f === "needs_you" && count
                              ? "border-warning bg-warning-soft text-warning-on-soft hover:border-foreground"
                              : "border-border bg-card text-foreground hover:border-foreground",
                        )}
                      >
                        {t(`filters.${f}`)}{" "}
                        {count !== null ? (
                          <span className="text-xs tabular-nums opacity-85">{count.toLocaleString("en-US")}</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                <ListSearch
                  value={q}
                  onChange={(next) => setFilters({ q: next })}
                  label={t("search")}
                  className="lg:max-w-72"
                />
              </div>

              {filter === "all" && (filterCount("needs_you") ?? 0) > 0 ? (
                <Alert className="border-warning bg-warning-soft text-warning-on-soft">
                  <IconMessage2 aria-hidden />
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-warning-on-soft">
                    {t("needsYouCallout", { count: filterCount("needs_you") ?? 0 })}
                    <Button type="button" variant="outline" size="sm" onClick={() => setFilters({ show: "needs_you" })}>
                      {t("needsYouShow")}
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : null}

              {items && items.length > 0 ? (
                <div id={listId} aria-busy={loading} className={cn(loading && "opacity-60")}>
                  <WorkList items={items} tone={filter === "needs_you" ? "action" : "default"} />
                </div>
              ) : total === 0 && !loading && !error ? (
                <ListNoMatches onClear={() => setFilters({ q: "", show: "all" })} />
              ) : null}
              <ListPager
                page={page}
                pageSize={pageSize}
                pageSizes={pageSizes}
                total={total}
                onPage={setPage}
                onPageSize={setPageSize}
                listId={listId}
                busy={loading}
              />
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
