"use client";

import {
  ArrowRight,
  BadgeCheck,
  Check,
  Columns3,
  Eye,
  Globe,
  Hourglass,
  Inbox,
  LogIn,
  Pause,
  PenLine,
  Play,
  RefreshCw,
  Scale,
  ScanSearch,
  ThumbsUp,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { JourneyIcon, JourneyStage } from "@/lib/how-it-works";
import { useT } from "@/lib/use-t";
import { cn } from "@/lib/utils";

import { JourneyScene } from "./JourneyScene";

const ICONS: Record<JourneyIcon, LucideIcon> = {
  signin: LogIn,
  write: PenLine,
  waiting: Hourglass,
  review: ScanSearch,
  accepted: BadgeCheck,
  published: Globe,
  queue: Inbox,
  read: Columns3,
  decide: ThumbsUp,
  conflict: Scale,
  update: RefreshCw,
};

const STEP_MS = 5200;

interface JourneyProps {
  stages: JourneyStage[];
  /** Message key of the accessible name of the whole walkthrough. */
  labelKey: string;
  /** Message key of the text on the marker that travels along the rail. */
  markerKey: string;
}

function StageLink({ href, children }: { href: string; children: React.ReactNode }) {
  const cls =
    "label-caps inline-flex h-11 items-center gap-2 bg-primary-fill px-5 text-primary-fill-foreground hover:bg-primary-container focus-visible:outline-2 focus-visible:outline-offset-2";
  return href.startsWith("/") ? (
    <Link href={href} className={cls}>
      {children}
    </Link>
  ) : (
    <a href={href} className={cls}>
      {children}
    </a>
  );
}

/**
 * An auto-playing walkthrough. A marker travels along a rail of stages while the panel below says what
 * happens there. It plays only while on screen, never for visitors who prefer reduced motion, and the
 * Pause button (and picking a stage) stops it; every stage is also reachable as a plain button.
 */
export function Journey({ stages, labelKey, markerKey }: JourneyProps) {
  const t = useT();
  const n = stages.length;
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // Autoplay follows the visitor's motion preference, including a change made while the page is open.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPlaying(!mq.matches);
    const onChange = (e: MediaQueryListEvent) => setPlaying(!e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!playing || !visible) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % n), STEP_MS);
    return () => window.clearInterval(id);
  }, [playing, visible, n]);

  const stage = stages[index];
  const centre = ((index + 0.5) / n) * 100;

  return (
    <div ref={rootRef} role="group" aria-label={t(labelKey)} className="border bg-surface-low">
      <div className="relative flex items-center justify-between gap-4 border-b px-4 py-3 md:px-6">
        {/* Time until the next step; shown only while playing. */}
        {playing ? (
          <span
            key={index}
            aria-hidden
            className="journey-timer absolute inset-x-0 -bottom-px h-0.5 origin-left bg-brand-gold"
            style={{ animationDuration: `${STEP_MS}ms`, animationPlayState: visible ? "running" : "paused" }}
          />
        ) : null}
        <p className="text-sm text-muted-foreground">
          {t("howItWorks.ui.stepOf", { current: index + 1, total: n })}
        </p>
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-pressed={playing}
          className="label-caps inline-flex h-9 items-center gap-2 border px-3 hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {playing ? <Pause aria-hidden className="size-3.5" /> : <Play aria-hidden className="size-3.5" />}
          {playing ? t("howItWorks.ui.pause") : t("howItWorks.ui.play")}
        </button>
      </div>

      <div className="relative px-2 pb-2 pt-4 md:px-6 md:pb-6 md:pt-14">
        {/* Desktop rail: the marker, a hairline, and the part already travelled. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-6 top-0 hidden md:block">
          <div
            className="absolute inset-x-0 top-4 transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none"
            style={{ transform: `translateX(${centre}%)` }}
          >
            <span className="label-caps relative inline-block -translate-x-1/2 whitespace-nowrap bg-brand-gold px-2.5 py-1 text-[0.6875rem] text-black">
              {t(markerKey)}
              <span className="absolute left-1/2 top-full size-0 -translate-x-1/2 border-x-[6px] border-t-[6px] border-x-transparent border-t-brand-gold" />
            </span>
          </div>
          <div className="absolute inset-x-0 top-20 h-px">
            <div className="absolute h-px bg-border" style={{ left: `${50 / n}%`, right: `${50 / n}%` }} />
            <div
              className="absolute h-0.5 origin-left bg-brand-teal transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
              style={{
                left: `${50 / n}%`,
                width: `${100 - 100 / n}%`,
                transform: `translateY(-50%) scaleX(${n > 1 ? index / (n - 1) : 0})`,
              }}
            />
          </div>
        </div>

        <ol className="relative grid gap-1 md:auto-cols-fr md:grid-flow-col md:gap-0">
          {stages.map((s, i) => {
            const StageIcon = ICONS[s.icon];
            const state = i === index ? "active" : i < index ? "done" : "todo";
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => {
                    setIndex(i);
                    setPlaying(false);
                  }}
                  aria-current={state === "active" ? "step" : undefined}
                  className="group flex w-full items-center gap-4 px-2 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 md:flex-col md:gap-3 md:px-1 md:py-0 md:text-center"
                >
                  <span
                    className={cn(
                      "relative z-10 flex size-12 shrink-0 items-center justify-center border-2 bg-background transition-colors duration-300",
                      state === "active" && "border-brand-teal bg-brand-teal text-white",
                      state === "done" && "border-brand-teal text-teal-ink",
                      state === "todo" && "text-muted-foreground group-hover:border-foreground group-hover:text-foreground",
                    )}
                  >
                    {state === "done" ? <Check aria-hidden className="size-5" /> : <StageIcon aria-hidden className="size-5" />}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={cn(
                        "block text-sm leading-5",
                        state === "active" ? "font-semibold text-foreground" : "text-muted-foreground group-hover:text-foreground",
                      )}
                    >
                      {t(`howItWorks.journey.${s.id}.title`)}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{t(`howItWorks.journey.${s.id}.actor`)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Every stage's panel shares one grid cell, so the walkthrough is always as tall as the
          tallest stage and nothing below it moves when the stage changes. */}
      <div aria-live={playing ? "off" : "polite"} className="grid border-t bg-background">
        {stages.map((st, i) => {
          const active = i === index;
          const StIcon = ICONS[st.icon];
          return (
            <div
              key={st.id}
              aria-hidden={!active}
              inert={!active}
              className={cn(
                "col-start-1 row-start-1 grid gap-8 px-4 py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:px-6 md:py-8",
                !active && "invisible",
              )}
            >
              <div>
                <div className="border bg-surface-low p-3 md:p-4">
                  <JourneyScene stageId={st.id} idle={!active} />
                </div>
                <p className="mt-4 inline-flex items-center gap-2 border bg-surface-low px-3 py-1.5 text-sm">
                  <Eye aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span>
                    <span className="text-muted-foreground">{t("howItWorks.ui.whoCanSee")}</span>
                    {t(`howItWorks.journey.${st.id}.visibility`)}
                  </span>
                </p>
                {st.link ? (
                  <div className="mt-5">
                    <StageLink href={st.link.href}>
                      {t(`howItWorks.journey.${st.id}.linkLabel`)}
                      <ArrowRight aria-hidden className="size-4" />
                    </StageLink>
                  </div>
                ) : null}
              </div>

              <div className={active ? "journey-text" : undefined}>
                <div className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center bg-brand-teal text-white">
                    <StIcon aria-hidden className="size-5" />
                  </span>
                  <h3 className="font-serif text-2xl leading-8 md:text-3xl md:leading-9">{t(`howItWorks.journey.${st.id}.title`)}</h3>
                </div>
                <p className="mt-4 max-w-[60ch] font-sans text-lg text-muted-foreground">{t(`howItWorks.journey.${st.id}.summary`)}</p>
                <ul className="mt-5 flex flex-col gap-3 border-t pt-5">
                  {st.steps.map((step, k) => (
                    <li
                      key={step}
                      className={cn("flex gap-3 text-[0.9375rem]", active && "journey-step")}
                      style={active ? { animationDelay: `${60 + k * 60}ms` } : undefined}
                    >
                      <Check aria-hidden className="mt-1 size-4 shrink-0 text-teal-ink" />
                      <span>{t(`howItWorks.journey.${st.id}.steps.${k}`)}</span>
                    </li>
                  ))}
                </ul>
                {st.branches ? (
                  <dl className="mt-6 grid gap-2 border-t pt-4">
                    <dt className="label-caps text-secondary">{t("howItWorks.ui.otherOutcomes")}</dt>
                    {st.branches.map((br, bi) => (
                      <dd key={br.label} className="text-sm">
                        <span className="font-semibold">{t(`howItWorks.journey.${st.id}.branches.${bi}.label`)}.</span>{" "}
                        <span className="text-muted-foreground">{t(`howItWorks.journey.${st.id}.branches.${bi}.text`)}</span>
                      </dd>
                    ))}
                  </dl>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
