"use client";

import { IconArrowRight, IconChevronRight, IconMessage2, IconPencilPlus } from "@tabler/icons-react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import { HgIcon, type HgIconName } from "@/components/hg-icon";
import { KindTile } from "@/components/contribute/work/kind-tile";
import { ProgressTimeline } from "@/components/contribute/work/progress-timeline";
import { StageBadge } from "@/components/contribute/work/stage-badge";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage } from "@/lib/api-client";
import { asStage, formatDay, needsAttention } from "@/lib/contribution-stage";
import { fetchMyWork } from "@/lib/my-work-api";
import { archivalPrimaryButton, archivalSecondaryButton } from "@/lib/shell-styles";
import type { ContributionStage, MyWorkItem, TypicalWait } from "@/lib/types/contribution";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;

type Filter = "all" | "needs_you" | "in_review" | "published" | "closed";
const FILTERS: Filter[] = ["all", "needs_you", "in_review", "published", "closed"];

const FILTER_STAGES: Record<Exclude<Filter, "all">, ContributionStage[]> = {
  needs_you: ["needs_you"],
  in_review: ["in_review", "processing", "draft"],
  published: ["published"],
  closed: ["not_accepted", "withdrawn", "superseded", "unknown"],
};

function inFilter(item: MyWorkItem, filter: Filter): boolean {
  return filter === "all" || FILTER_STAGES[filter].includes(asStage(item.stage));
}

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

  const [items, setItems] = useState<MyWorkItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [wait, setWait] = useState<TypicalWait | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");

  const load = useCallback(
    async (cursor: string | null) => {
      if (!token) return;
      setError(null);
      try {
        const page = await fetchMyWork(token, { cursor, limit: PAGE_SIZE });
        setItems((prev) => (cursor && prev ? [...prev, ...page.results] : page.results));
        setNext(page.next);
        if (!cursor) setWait(page.typical_wait ?? null);
      } catch (err) {
        setError(getApiErrorMessage(err, t("loadFailed")));
        setItems((prev) => prev ?? []);
      }
    },
    [token, t],
  );

  useEffect(() => {
    if (sessionStatus === "authenticated") void load(null);
  }, [sessionStatus, load]);

  const all = useMemo(() => items ?? [], [items]);
  // Counts appear only once every page is loaded, so they are never partial.
  const complete = items !== null && next === null;

  const journeyCounts = useMemo(() => {
    if (!complete) return null;
    const stages = all.map((i) => asStage(i.stage));
    return {
      received: stages.filter((s) => s !== "draft").length,
      review: stages.filter((s) => s === "in_review" || s === "processing" || s === "needs_you").length,
      published: stages.filter((s) => s === "published").length,
    };
  }, [all, complete]);

  const filterCount = (f: Filter) => all.filter((i) => inFilter(i, f)).length;
  const visible = all.filter((i) => inFilter(i, filter));
  const needsYou = filter === "all" ? visible.filter((i) => needsAttention(asStage(i.stage))) : [];
  const rest = filter === "all" ? visible.filter((i) => !needsAttention(asStage(i.stage))) : visible;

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
      ) : items === null ? (
        <ul className="divide-y divide-border border border-border bg-card" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex gap-4 p-5">
              <span className="size-11 animate-pulse bg-muted" />
              <span className="flex-1 space-y-2">
                <span className="block h-3 w-24 animate-pulse bg-muted" />
                <span className="block h-4 w-2/3 animate-pulse bg-muted" />
                <span className="block h-3 w-1/2 animate-pulse bg-muted" />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          {error ? (
            <section role="alert" className="flex flex-wrap items-center justify-between gap-3 border border-destructive/40 bg-destructive/5 p-5">
              <p className="text-sm text-foreground">{error}</p>
              <Button size="sm" variant="outline" onClick={() => void load(null)}>
                {t("tryAgain")}
              </Button>
            </section>
          ) : null}

          {all.length === 0 && !error ? (
            <section className="flex flex-col items-center gap-4 border border-dashed border-border bg-card px-6 py-14 text-center">
              <span className="flex size-14 items-center justify-center border border-border bg-secondary text-secondary-foreground">
                <HgIcon name="contribute" className="size-7" />
              </span>
              <h2 className="font-serif text-2xl font-semibold">{t("emptyTitle")}</h2>
              <p className="max-w-md text-pretty text-muted-foreground">{t("emptyBody")}</p>
              <Button asChild className={cn(archivalPrimaryButton, "h-11 px-5")}>
                <Link href="/contribute">{t("startContributing")}</Link>
              </Button>
            </section>
          ) : null}

          {all.length > 0 ? (
            <div role="group" aria-label={t("filters.label")} className="flex flex-wrap gap-2">
              {FILTERS.map((f) => {
                const active = filter === f;
                return (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(f)}
                    className={cn(
                      "inline-flex h-9 items-center gap-2 border px-3.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                      active
                        ? "border-primary-fill bg-primary-fill text-primary-fill-foreground"
                        : "border-border bg-card text-foreground hover:border-foreground",
                    )}
                  >
                    {t(`filters.${f}`)}
                    {complete ? (
                      <span className={cn("text-xs tabular-nums", active ? "opacity-85" : "text-muted-foreground")}>
                        {filterCount(f)}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : null}

          {needsYou.length > 0 ? (
            <section aria-labelledby="needs-you-heading" className="space-y-4">
              <h2 id="needs-you-heading" className="flex items-center gap-3 font-serif text-2xl font-semibold">
                {t("waitingForYou")}
                <span className="inline-flex h-7 min-w-7 items-center justify-center bg-warning-soft px-2 font-sans text-sm text-warning-on-soft">
                  {needsYou.length}
                </span>
              </h2>
              <WorkList items={needsYou} tone="action" />
            </section>
          ) : null}

          {all.length > 0 ? (
            <section aria-labelledby="all-heading" className="space-y-4">
              <h2 id="all-heading" className="font-serif text-2xl font-semibold">
                {filter === "all" ? t("everythingElse") : t(`filters.${filter}`)}
              </h2>
              {rest.length > 0 ? (
                <WorkList items={rest} />
              ) : (
                <p className="border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                  {t("noMatches")}
                </p>
              )}
            </section>
          ) : null}

          {next ? (
            <div className="text-center">
              <Button
                variant="outline"
                className="h-11 px-6"
                disabled={loadingMore}
                onClick={async () => {
                  setLoadingMore(true);
                  await load(next);
                  setLoadingMore(false);
                }}
              >
                {t("loadMore")}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
