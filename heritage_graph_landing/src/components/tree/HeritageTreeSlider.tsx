"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, ExternalLink, List, Network, Pause, Play, X } from "lucide-react";

import { HgIcon } from "@/components/hg-icon";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/use-t";
import {
  CLUSTERS,
  SLIDE_COUNT,
  cameraFor,
  clusterByKey,
  graftsOf,
  slideFromHash,
  slugOfSlide,
  type ClusterKey,
  type Graft,
  type GraftLine,
} from "./tree-data";

const TOUR_MS = 8000;
const GLIDE = "transform 900ms cubic-bezier(0.22, 1, 0.36, 1)";

interface HeritageTreeSliderProps {
  /** The server-rendered banyan (`<BanyanTree />`). */
  children: ReactNode;
}

/**
 * The homepage cluster slider: one stage, twelve slides (the whole tree, then eleven branches).
 * Moving between slides never swaps pictures: the camera glides along the same tree, so the visitor
 * always sees where a branch sits in the whole. ARIA carousel pattern, no autoplay.
 */
export function HeritageTreeSlider({ children }: HeritageTreeSliderProps) {
  const t = useT("tree");
  const [index, setIndex] = useState(0);
  const [openGraft, setOpenGraft] = useState<number | null>(null);
  const [touring, setTouring] = useState(false);
  const [listView, setListView] = useState(false);
  const [compact, setCompact] = useState(false);
  const [announce, setAnnounce] = useState("");
  const stageRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const indexRef = useRef(0);
  const announced = useRef(false);
  const swipe = useRef<{ x: number; y: number } | null>(null);

  const nameOf = useCallback(
    (i: number) => (i === 0 ? t("overview.name") : t(`clusters.${CLUSTERS[i - 1].key}.name`)),
    [t],
  );

  const goTo = useCallback((i: number, history: "push" | "replace" = "push") => {
    const next = ((i % SLIDE_COUNT) + SLIDE_COUNT) % SLIDE_COUNT;
    indexRef.current = next;
    setIndex(next);
    const url = next === 0 ? window.location.pathname + window.location.search : `#${slugOfSlide(next)}`;
    if (history === "push") window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  }, []);

  const navigate = useCallback(
    (i: number) => {
      setTouring(false);
      setOpenGraft(null);
      goTo(i);
    },
    [goTo],
  );

  // Deep links: each slide has its own address, and Back walks the slides.
  useEffect(() => {
    const sync = () => {
      const s = slideFromHash(window.location.hash);
      if (s === null && window.location.hash) return;
      indexRef.current = s ?? 0;
      setIndex(s ?? 0);
      setOpenGraft(null);
    };
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const on = () => setCompact(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  // Ink the current branch and its grafts; wash everything else to 20%.
  useEffect(() => {
    const root = stageRef.current;
    if (!root) return;
    const key = index === 0 ? null : CLUSTERS[index - 1].key;
    root.querySelectorAll<SVGElement>("[data-tree-part]").forEach((el) => {
      const part = el.dataset.treePart;
      let state = "rest";
      if (!key && part === "feed") state = "dim";
      else if (key) {
        if (part === "branch" || part === "feed") state = el.dataset.cluster === key ? "lit" : "dim";
        else if (part === "graft") state = (el.dataset.clusters ?? "").split(" ").includes(key) ? "lit" : "dim";
        else state = "dim";
      }
      el.dataset.state = state;
    });
  }, [index, listView]);

  useEffect(() => {
    if (!announced.current) {
      announced.current = true;
      return;
    }
    setAnnounce(t("slideOf", { n: index + 1, total: SLIDE_COUNT, name: nameOf(index) }));
    tabsRef.current
      ?.querySelector<HTMLElement>(`[data-tab="${index}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [index, nameOf, t]);

  // "Tour the tree": eight seconds a slide, always with a visible Pause.
  useEffect(() => {
    if (!touring) return;
    const id = window.setInterval(() => goTo(indexRef.current + 1, "replace"), TOUR_MS);
    return () => window.clearInterval(id);
  }, [touring, goTo]);

  function onKeyDown(e: React.KeyboardEvent) {
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, select")) return;
    const moves: Record<string, number> = {
      ArrowRight: index + 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: SLIDE_COUNT - 1,
    };
    if (!(e.key in moves)) return;
    e.preventDefault();
    navigate(moves[e.key]);
  }

  function onPointerDown(e: React.PointerEvent) {
    if (e.pointerType === "mouse") return;
    swipe.current = { x: e.clientX, y: e.clientY };
  }

  function onPointerUp(e: React.PointerEvent) {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) navigate(index + (dx < 0 ? 1 : -1));
  }

  /** Follow a graft: glide to the branch at its other end and open its card there. */
  function followGraft(g: Graft, from: ClusterKey) {
    setTouring(false);
    const other = g.joins.find((k) => k !== from);
    if (other && openGraft !== g.n) {
      goTo(CLUSTERS.findIndex((c) => c.key === other) + 1);
    }
    setOpenGraft(openGraft === g.n ? null : g.n);
  }

  const camera = cameraFor(index, compact);
  const cluster = index === 0 ? null : CLUSTERS[index - 1];

  return (
    <section
      aria-roledescription="carousel"
      aria-label={t("regionLabel")}
      onKeyDown={onKeyDown}
      className="hgt-scope scroll-mt-16 border-y border-border"
    >
      <p id="hgt-title" className="sr-only">
        {t("svgTitle")}
      </p>
      <div className="sr-only" aria-live={touring ? "off" : "polite"} aria-atomic="true">
        {announce}
      </div>

      {/* Phones and tablets: branch tabs across the top. */}
      <div
        ref={tabsRef}
        role="group"
        aria-label={t("tabs")}
        className={cn("flex gap-1 overflow-x-auto border-b border-border px-3 [scrollbar-width:none] lg:hidden", listView && "hidden")}
      >
        {Array.from({ length: SLIDE_COUNT }, (_, i) => (
          <button
            key={i}
            type="button"
            data-tab={i}
            aria-current={i === index ? "true" : undefined}
            onClick={() => navigate(i)}
            className={cn(
              "min-h-11 shrink-0 border-b-2 px-3 font-sans text-sm whitespace-nowrap transition-colors",
              i === index ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {i === 0 ? t("overview.name") : t(`clusters.${CLUSTERS[i - 1].key}.short`)}
          </button>
        ))}
      </div>

      {listView ? (
        <TreeList onShow={(i) => {
          setListView(false);
          navigate(i);
        }} />
      ) : (
        <div className="mx-auto grid max-w-[1440px] lg:grid-cols-[minmax(0,2fr)_minmax(21rem,1fr)]">
          <div
            ref={stageRef}
            data-overview={index === 0}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onPointerCancel={() => (swipe.current = null)}
            className="group/stage relative aspect-[160/94] touch-pan-y overflow-hidden bg-background lg:sticky lg:top-16 lg:self-start"
          >
            <div
              className="absolute inset-0 origin-top-left will-change-transform motion-reduce:!transition-none"
              style={{
                transform: `translate(${camera.x}%, ${camera.y}%) scale(${camera.scale})`,
                transition: GLIDE,
              }}
            >
              {children}
            </div>
          </div>

          <div
            role="group"
            aria-roledescription="slide"
            aria-label={t("slideOf", { n: index + 1, total: SLIDE_COUNT, name: nameOf(index) })}
            className="border-t border-border px-5 py-7 md:px-8 lg:border-t-0 lg:border-l lg:py-9"
          >
            <div key={index} className="animate-[hgt-fade_480ms_ease-out_both]">
              {cluster ? (
                <ClusterPanel
                  clusterKey={cluster.key}
                  openGraft={openGraft}
                  onGraft={(g) => followGraft(g, cluster.key)}
                  onClose={() => setOpenGraft(null)}
                />
              ) : (
                <OverviewPanel onStart={() => navigate(1)} />
              )}
            </div>
          </div>
        </div>
      )}

      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border py-2 pl-3 pr-28 md:pl-6 md:pr-32">
        <div className={cn("flex items-center", listView && "invisible")}>
          <IconButton label={t("prev")} onClick={() => navigate(index - 1)}>
            <ChevronLeft className="size-5" aria-hidden />
          </IconButton>
          <span className="px-2 font-mono text-sm tabular-nums text-muted-foreground lg:hidden">
            {t("counter", { n: index + 1, total: SLIDE_COUNT })}
          </span>
          <div className="hidden items-center lg:flex">
            {Array.from({ length: SLIDE_COUNT }, (_, i) => (
              <button
                key={i}
                type="button"
                aria-label={t("goTo", { name: nameOf(i) })}
                aria-current={i === index ? "true" : undefined}
                onClick={() => navigate(i)}
                className="group relative grid size-11 place-items-center outline-none"
              >
                <span
                  className={cn(
                    "block rounded-full transition-all duration-300",
                    i === index ? "size-3 bg-foreground" : "size-2 bg-ink/30 group-hover:bg-ink/70",
                    "group-focus-visible:outline-2 group-focus-visible:outline-offset-4 group-focus-visible:outline-foreground",
                  )}
                />
                <span
                  aria-hidden
                  className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 bg-foreground px-2 py-1 font-sans text-xs whitespace-nowrap text-background opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                >
                  {nameOf(i)}
                </span>
              </button>
            ))}
          </div>
          <IconButton label={t("next")} onClick={() => navigate(index + 1)}>
            <ChevronRight className="size-5" aria-hidden />
          </IconButton>
        </div>

        <div className="flex items-center gap-1">
          {!listView && (
            <button
              type="button"
              aria-pressed={touring}
              onClick={() => {
                setOpenGraft(null);
                setTouring((v) => !v);
              }}
              className="inline-flex min-h-11 items-center gap-2 px-3 font-sans text-sm text-foreground hover:bg-surface-low"
            >
              {touring ? <Pause className="size-4" aria-hidden /> : <Play className="size-4" aria-hidden />}
              {touring ? t("pause") : t("tour")}
            </button>
          )}
          <button
            type="button"
            aria-pressed={listView}
            onClick={() => {
              setTouring(false);
              setListView((v) => !v);
            }}
            className="inline-flex min-h-11 items-center gap-2 px-3 font-sans text-sm text-foreground hover:bg-surface-low"
          >
            {listView ? <Network className="size-4" aria-hidden /> : <List className="size-4" aria-hidden />}
            {listView ? t("viewTree") : t("viewList")}
          </button>
        </div>
      </div>
    </section>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid size-11 place-items-center text-foreground transition-colors hover:bg-surface-low focus-visible:outline-2 focus-visible:outline-primary"
    >
      {children}
    </button>
  );
}

/** The line style of a graft, as a small crimson glyph: it carries meaning, so it has a text twin. */
function GraftGlyph({ line, className }: { line: GraftLine; className?: string }) {
  return (
    <svg viewBox="0 0 28 12" aria-hidden className={cn("h-3 w-7 shrink-0", className)}>
      {line === "knot" ? (
        <>
          <circle cx="14" cy="6" r="4.4" className="fill-none stroke-primary" strokeWidth="1.8" />
          <circle cx="14" cy="6" r="1.5" className="fill-primary" />
        </>
      ) : (
        <path d="M1 6H27" className="stroke-primary" strokeWidth="2" strokeDasharray={line === "dashed" ? "5 3" : undefined} />
      )}
    </svg>
  );
}

function OverviewPanel({ onStart }: { onStart: () => void }) {
  const t = useT("tree");
  return (
    <>
      <h2 className="text-balance font-serif text-[2rem] font-semibold leading-[1.1] md:text-[2.5rem]">{t("overview.name")}</h2>
      <p className="mt-4 max-w-[62ch] font-sans text-base leading-relaxed text-pretty text-foreground">{t("overview.intro")}</p>
      <p className="mt-3 max-w-[62ch] font-sans text-base leading-relaxed text-pretty text-muted-foreground">{t("overview.grafts")}</p>
      <h3 className="mt-7 font-sans text-sm font-semibold text-foreground">{t("legend.title")}</h3>
      <ul className="mt-3 space-y-2.5 font-sans text-sm text-muted-foreground">
        {(["solid", "dashed", "knot"] as const).map((line) => (
          <li key={line} className="flex items-center gap-3">
            <GraftGlyph line={line} />
            {t(`legend.${line}`)}
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onStart}
        className="mt-8 inline-flex min-h-11 items-center gap-2 bg-foreground px-5 font-sans text-sm font-medium text-background transition-colors hover:bg-foreground/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        {t("overview.start")}
        <ArrowRight className="size-4" aria-hidden />
      </button>
    </>
  );
}

interface ClusterPanelProps {
  clusterKey: ClusterKey;
  openGraft: number | null;
  onGraft: (g: Graft) => void;
  onClose: () => void;
}

function ClusterPanel({ clusterKey, openGraft, onGraft, onClose }: ClusterPanelProps) {
  const t = useT("tree");
  const c = clusterByKey(clusterKey);
  const grafts = graftsOf(clusterKey);
  const open = grafts.find((g) => g.n === openGraft) ?? null;
  return (
    <>
      <h2 className="text-balance font-serif text-[2rem] font-semibold leading-[1.1] md:text-[2.5rem]">
        {t(`clusters.${clusterKey}.name`)}
      </h2>
      {c.endonyms.length > 0 && (
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-sans text-base text-muted-foreground">
          {c.endonyms.map((e) => (
            <span key={e.text} lang={e.lang} dir={e.dir}>
              {e.text}
            </span>
          ))}
        </p>
      )}
      <p className="mt-4 max-w-[62ch] font-sans text-base leading-relaxed text-pretty text-foreground">{t(`clusters.${clusterKey}.intro`)}</p>

      <h3 className="mt-6 font-sans text-sm font-semibold text-foreground">{t("graftsHeading")}</h3>
      <div className="mt-3 flex flex-wrap gap-2">
        {grafts.map((g) => (
          <button
            key={g.n}
            type="button"
            aria-expanded={open?.n === g.n}
            aria-controls="hgt-graft-card"
            onClick={() => onGraft(g)}
            className={cn(
              "inline-flex min-h-10 items-center gap-2 border px-3 font-sans text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
              open?.n === g.n
                ? "border-primary bg-surface-low text-foreground shadow-[inset_0_-2px_0_var(--primary)]"
                : "border-primary/50 text-primary hover:border-primary hover:bg-surface-low",
            )}
          >
            <GraftGlyph line={g.line} />
            {t("graftChip", { n: g.n, name: t(`grafts.${g.n}.name`) })}
          </button>
        ))}
      </div>

      {open && <GraftCard g={open} onClose={onClose} />}

      <div className="mt-7 space-y-4">
        {c.exploreCountry && (
          <Link
            href={`/explore?country=${c.exploreCountry}`}
            className="inline-flex min-h-11 items-center gap-2 bg-foreground px-5 font-sans text-sm font-medium text-background transition-colors hover:bg-foreground/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            {t("explore")}
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        )}
        <p className="flex max-w-[52ch] items-start gap-2.5 font-sans text-sm text-muted-foreground">
          <HgIcon name="community" className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t("inPreparation")}
        </p>
      </div>
    </>
  );
}

function GraftCard({ g, onClose }: { g: Graft; onClose: () => void }) {
  const t = useT("tree");
  const joins =
    g.joins.length === 1
      ? t("graftCard.inside", { name: t(`clusters.${g.joins[0]}.name`) })
      : g.joins.map((k) => t(`clusters.${k}.name`)).join(" ↔ ");
  return (
    <article id="hgt-graft-card" className="mt-4 border border-border bg-surface-low p-5" aria-labelledby="hgt-graft-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 font-sans text-sm text-primary">
            <GraftGlyph line={g.line} />
            {t("graftCard.label", { n: g.n })}
            {g.debated && (
              <span className="border border-primary/60 px-1.5 py-0.5 font-sans text-xs text-primary">{t("graftCard.debated")}</span>
            )}
          </p>
          <h4 id="hgt-graft-title" className="mt-1 font-serif text-2xl font-semibold leading-tight">
            {t(`grafts.${g.n}.name`)}
          </h4>
        </div>
        <button
          type="button"
          aria-label={t("graftCard.close")}
          onClick={onClose}
          className="-mr-2 -mt-2 grid size-11 shrink-0 place-items-center hover:bg-background focus-visible:outline-2 focus-visible:outline-primary"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <p className="mt-3 font-sans text-sm leading-relaxed text-pretty text-foreground">{t(`grafts.${g.n}.summary`)}</p>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 font-sans text-sm">
        <dt className="text-muted-foreground">{t("graftCard.joins")}</dt>
        <dd>{joins}</dd>
        <dt className="text-muted-foreground">{t("graftCard.when")}</dt>
        <dd>{t(`grafts.${g.n}.when`)}</dd>
        <dt className="text-muted-foreground">{t("graftCard.how")}</dt>
        <dd>
          {t(`grafts.${g.n}.how`)} <span className="text-muted-foreground">({t(`legend.${g.line}`)})</span>
        </dd>
        <dt className="text-muted-foreground">{t("graftCard.sources")}</dt>
        <dd className="flex flex-col gap-1">
          {g.sources.map((s) => (
            <a
              key={s.href}
              href={s.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary"
            >
              {s.label}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
          ))}
        </dd>
      </dl>
      <p className="mt-4 border-t border-border pt-3 font-sans text-xs text-muted-foreground">{t("graftCard.placeholder")}</p>
    </article>
  );
}

/** "View as list": the whole tree as nested links, for screen readers and slow connections. */
function TreeList({ onShow }: { onShow: (i: number) => void }) {
  const t = useT("tree");
  return (
    <div className="mx-auto max-w-[1440px] px-5 py-8 md:px-8">
      <h2 className="font-serif text-[2rem] font-semibold leading-tight">{t("list.heading")}</h2>
      <p className="mt-2 font-sans text-base text-muted-foreground">{t("list.intro")}</p>
      <ol className="mt-6 grid gap-x-10 gap-y-7 md:grid-cols-2 xl:grid-cols-3">
        {CLUSTERS.map((c, i) => (
          <li key={c.key} className="border-t border-border pt-4">
            <h3 className="font-serif text-xl font-semibold">{t(`clusters.${c.key}.name`)}</h3>
            <p className="mt-1 font-sans text-sm text-muted-foreground">{t(`clusters.${c.key}.anchors`)}</p>
            <button
              type="button"
              onClick={() => onShow(i + 1)}
              className="mt-2 inline-flex min-h-10 items-center gap-1.5 font-sans text-sm text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary"
            >
              {t("list.show")}
              <ArrowRight className="size-3.5" aria-hidden />
            </button>
            <ul className="mt-2 space-y-2">
              {graftsOf(c.key).map((g) => (
                <li key={g.n} className="flex items-start gap-2 font-sans text-sm">
                  <GraftGlyph line={g.line} className="mt-1" />
                  <span>
                    {t("graftChip", { n: g.n, name: t(`grafts.${g.n}.name`) })}
                    <span className="text-muted-foreground"> ({t(`legend.${g.line}`)}) </span>
                    {g.sources.map((s, k) => (
                      <a
                        key={s.href}
                        href={s.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline decoration-primary/40 underline-offset-4"
                      >
                        {k > 0 ? `, ${s.label}` : s.label}
                      </a>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}
