"use client";

import {
  IconArrowUpRight,
  IconCheck,
  IconChevronRight,
  IconCircleCheck,
  IconCopy,
  IconDatabase,
  IconMessage2,
  IconPencilPlus,
  IconPlus,
} from "@tabler/icons-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { HgIcon } from "@/components/hg-icon";
import { ConsentLink } from "@/components/contribute/support/links";
import { KindTile } from "@/components/contribute/work/kind-tile";
import { ProgressTimeline } from "@/components/contribute/work/progress-timeline";
import { StageBadge } from "@/components/contribute/work/stage-badge";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage, isApiError } from "@/lib/api-client";
import {
  TONE_CLASS,
  asStage,
  eventKey,
  formatDay,
  needsAttention,
  stageMeta,
} from "@/lib/contribution-stage";
import { fetchMyWorkItem } from "@/lib/my-work-api";
import { archivalPrimaryButton, archivalSecondaryButton } from "@/lib/shell-styles";
import type { ContributionKind, MyWorkDetail } from "@/lib/types/contribution";
import { cn } from "@/lib/utils";

interface ContributionDetailProps {
  kind: ContributionKind | null;
  id: string;
}

type LoadState =
  | { phase: "loading" }
  | { phase: "ready"; item: MyWorkDetail }
  | { phase: "missing" }
  | { phase: "error"; message: string };

/**
 * One contribution's page: proof of receipt, where it is now, what happens
 * next, the reviewer's full note and the way to act on it, and its history.
 */
export function ContributionDetail({ kind, id }: ContributionDetailProps) {
  const t = useTranslations("myContributions");
  const { data: session, status: sessionStatus } = useSession();
  const justSubmitted = useSearchParams().get("submitted") === "1";
  const token = (session as { accessToken?: string } | null)?.accessToken;
  const [state, setState] = useState<LoadState>({ phase: "loading" });

  const load = useCallback(async () => {
    if (!token) return;
    if (kind === null) {
      setState({ phase: "missing" });
      return;
    }
    setState({ phase: "loading" });
    try {
      setState({ phase: "ready", item: await fetchMyWorkItem(token, kind, id) });
    } catch (err) {
      if (isApiError(err) && err.status === 404) {
        setState({ phase: "missing" });
      } else {
        setState({ phase: "error", message: getApiErrorMessage(err, t("detail.loadFailed")) });
      }
    }
  }, [token, kind, id, t]);

  useEffect(() => {
    if (sessionStatus === "authenticated") void load();
  }, [sessionStatus, load]);

  const title = state.phase === "ready" ? state.item.title || t("untitled") : null;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-8 pb-16">
      <nav aria-label={t("detail.breadcrumb")} className="flex items-center gap-1.5 pt-2 text-sm">
        <Link
          href="/contribute/my-contributions"
          className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          {t("detail.breadcrumb")}
        </Link>
        {title ? (
          <>
            <IconChevronRight aria-hidden className="size-4 text-muted-foreground" />
            <span aria-current="page" className="truncate text-foreground">
              {title}
            </span>
          </>
        ) : null}
      </nav>

      {state.phase === "loading" ? (
        <div aria-busy="true" className="space-y-6">
          <div className="flex gap-4">
            <span className="size-14 animate-pulse bg-muted" />
            <span className="flex-1 space-y-3">
              <span className="block h-3 w-32 animate-pulse bg-muted" />
              <span className="block h-8 w-2/3 animate-pulse bg-muted" />
            </span>
          </div>
          <div className="h-36 animate-pulse border border-border bg-card" />
        </div>
      ) : state.phase === "missing" ? (
        <section role="status" className="flex flex-col items-center gap-4 border border-dashed border-border bg-card px-6 py-14 text-center">
          <span className="flex size-14 items-center justify-center border border-border bg-muted text-muted-foreground">
            <HgIcon name="help" className="size-7" />
          </span>
          <h1 className="font-serif text-2xl font-semibold">{t("detail.notFoundTitle")}</h1>
          <p className="max-w-md text-muted-foreground">{t("detail.notFoundBody")}</p>
          <Button asChild variant="outline" className={cn(archivalSecondaryButton, "h-11 px-5")}>
            <Link href="/contribute/my-contributions">{t("detail.back")}</Link>
          </Button>
        </section>
      ) : state.phase === "error" ? (
        <section role="alert" className="flex flex-wrap items-center justify-between gap-3 border border-destructive/40 bg-destructive/5 p-5">
          <p className="text-sm">{state.message}</p>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            {t("tryAgain")}
          </Button>
        </section>
      ) : (
        <Ready item={state.item} justSubmitted={justSubmitted} />
      )}
    </div>
  );
}

function CopyRef({ value }: { value: string }) {
  const t = useTranslations("myContributions.detail");
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          /* clipboard unavailable: the reference stays visible to copy by hand */
        }
      }}
      className="inline-flex h-8 items-center gap-1.5 border border-border bg-card px-2.5 font-mono text-sm transition-colors hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      aria-label={copied ? t("copied") : t("copy")}
    >
      {value}
      {copied ? (
        <IconCheck aria-hidden className="size-4 text-success" />
      ) : (
        <IconCopy aria-hidden className="size-4 text-muted-foreground" />
      )}
    </button>
  );
}

function Ready({ item, justSubmitted }: { item: MyWorkDetail; justSubmitted: boolean }) {
  const t = useTranslations("myContributions");
  const locale = useLocale();
  const stage = asStage(item.stage);
  const meta = stageMeta(stage);
  const attention = needsAttention(stage);
  const feedback = item.latest_feedback;
  const reviewer = feedback
    ? [...item.timeline].reverse().find((e) => e.note === feedback.text)?.actor ?? null
    : null;

  return (
    <>
      {justSubmitted ? (
        <section role="status" className="flex flex-col gap-4 border border-success/40 bg-success/10 p-6 sm:flex-row sm:items-center">
          <IconCircleCheck aria-hidden className="size-10 shrink-0 text-success" stroke={1.5} />
          <div className="flex-1 space-y-1">
            <h2 className="font-serif text-2xl font-semibold">{t("detail.receiptTitle")}</h2>
            <p className="text-sm leading-relaxed text-foreground/85">
              {t("detail.receiptBody", { ref: item.ref })}
            </p>
          </div>
          <CopyRef value={item.ref} />
        </section>
      ) : null}

      <header className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <KindTile kind={item.kind} size="lg" />
        <div className="min-w-0 flex-1 space-y-3">
          <p className="label-caps text-muted-foreground">{t(`kinds.${item.kind}`)}</p>
          <h1 className="text-balance font-serif text-3xl font-semibold leading-tight md:text-4xl">
            {item.title || t("untitled")}
          </h1>
          <div className="flex flex-wrap items-center gap-3">
            <StageBadge stage={stage} />
            <span className="text-sm text-muted-foreground">
              {t("submittedOn", { date: formatDay(locale, item.submitted_at) })}
            </span>
          </div>
        </div>
      </header>

      {item.kind === "entity" ? <ConsentLink entityId={item.id} /> : null}

      <section className="border border-border bg-card px-4 py-6 md:px-8">
        <ProgressTimeline stage={stage} />
      </section>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0 space-y-6">
          <section
            aria-labelledby="next-heading"
            className={cn("flex gap-4 border p-5", TONE_CLASS[meta.tone])}
          >
            <HgIcon name={meta.icon} className="mt-0.5 size-6 shrink-0" />
            <div className="space-y-1">
              <h2 id="next-heading" className="font-medium">
                {t("detail.nextHeading")}
              </h2>
              <p className="text-sm leading-relaxed text-foreground/90">{t(`stages.${stage}.hint`)}</p>
              {attention && item.links.revise ? (
                <Button asChild className={cn(archivalPrimaryButton, "mt-3 h-10 gap-2 px-4")}>
                  <Link href={item.links.revise}>
                    <IconPencilPlus aria-hidden className="size-4" />
                    {t("detail.revise")}
                  </Link>
                </Button>
              ) : null}
            </div>
          </section>

          {feedback ? (
            <figure
              aria-labelledby="feedback-heading"
              className={cn("space-y-3 border bg-card p-6", attention ? "border-warning" : "border-border")}
            >
              <figcaption id="feedback-heading" className="flex items-center gap-2 text-sm font-medium">
                <IconMessage2 aria-hidden className="size-5 text-muted-foreground" />
                {reviewer ? t("detail.noteFrom", { name: reviewer }) : t("detail.feedbackHeading")}
              </figcaption>
              <blockquote className="whitespace-pre-wrap text-base leading-relaxed text-foreground">
                {feedback.text}
              </blockquote>
              <p className="text-xs text-muted-foreground">
                {t("detail.feedbackAt", { date: formatDay(locale, feedback.at) })}
              </p>
            </figure>
          ) : null}

          <section aria-labelledby="history-heading" className="space-y-4">
            <h2 id="history-heading" className="font-serif text-2xl font-semibold">
              {t("detail.historyHeading")}
            </h2>
            {item.timeline.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("detail.noHistory")}</p>
            ) : (
              <ol className="relative space-y-6 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-px before:bg-border">
                {item.timeline.map((event, i) => {
                  const last = i === item.timeline.length - 1;
                  const repeatsNote = !!feedback && event.note === feedback.text;
                  return (
                    <li key={`${event.event}-${event.at}-${i}`} className="relative pl-7">
                      <span
                        aria-hidden
                        className={cn(
                          "absolute top-1.5 left-0 size-[11px] rounded-full border-2",
                          last ? "border-foreground bg-foreground" : "border-border bg-card",
                        )}
                      />
                      <p className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-medium">{t(`events.${eventKey(event.event)}`)}</span>
                        <span className="text-xs text-muted-foreground">
                          {formatDay(locale, event.at)} ·{" "}
                          {event.actor ? t("actor.by", { name: event.actor }) : t("actor.system")}
                        </span>
                      </p>
                      {event.note ? (
                        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                          {repeatsNote ? t("detail.noteInHistory") : event.note}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-24 lg:self-start">
          <section aria-labelledby="actions-heading" className="space-y-3 border border-border bg-card p-5">
            <h2 id="actions-heading" className="label-caps text-muted-foreground">
              {t("detail.actionsHeading")}
            </h2>
            {item.links.revise && !attention ? (
              <Button asChild className={cn(archivalPrimaryButton, "h-11 w-full gap-2")}>
                <Link href={item.links.revise}>
                  <IconPencilPlus aria-hidden className="size-4" />
                  {t("detail.revise")}
                </Link>
              </Button>
            ) : null}
            {item.links.live ? (
              <Button asChild className={cn(archivalPrimaryButton, "h-11 w-full gap-2")}>
                <Link href={item.links.live}>
                  {t("detail.viewLive")}
                  <IconArrowUpRight aria-hidden className="size-4" />
                </Link>
              </Button>
            ) : null}
            {item.kind === "entity" && !item.links.live ? (
              <Button asChild variant="outline" className={cn(archivalSecondaryButton, "h-11 w-full gap-2")}>
                <Link href={`/knowledge/entity/view/${encodeURIComponent(item.id)}`}>
                  {t("detail.viewSent")}
                </Link>
              </Button>
            ) : null}
            {item.kind === "dataset" ? (
              <Button asChild className={cn(archivalPrimaryButton, "h-11 w-full gap-2")}>
                <Link href={`/contribute/dataset/${encodeURIComponent(item.id)}`}>
                  <IconDatabase aria-hidden className="size-4" />
                  {t("detail.openDataset")}
                </Link>
              </Button>
            ) : null}
            <Button asChild variant="outline" className={cn(archivalSecondaryButton, "h-11 w-full gap-2")}>
              <Link href="/contribute">
                <IconPlus aria-hidden className="size-4" />
                {t("detail.addAnother")}
              </Link>
            </Button>
          </section>

          <section aria-labelledby="facts-heading" className="border border-border bg-card p-5">
            <h2 id="facts-heading" className="label-caps text-muted-foreground">
              {t("detail.facts.heading")}
            </h2>
            <dl className="mt-3 divide-y divide-border text-sm">
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-muted-foreground">{t("detail.facts.kind")}</dt>
                <dd className="font-medium">{t(`kinds.${item.kind}`)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-muted-foreground">{t("detail.facts.reference")}</dt>
                <dd>
                  <CopyRef value={item.ref} />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-muted-foreground">{t("detail.facts.submitted")}</dt>
                <dd>{formatDay(locale, item.submitted_at)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5">
                <dt className="text-muted-foreground">{t("detail.facts.updated")}</dt>
                <dd>{formatDay(locale, item.updated_at)}</dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </>
  );
}
